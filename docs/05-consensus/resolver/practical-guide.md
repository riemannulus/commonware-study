# Resolver Practical Guide (실전 가이드)

이 문서는 Resolver primitive를 실제로 구현하고 통합하는 방법을 단계별로 안내합니다.

## 1. Resolver Trait 구현하기

### Step 1: 기본 구조 정의

```rust
use commonware_resolver::{Resolver, ResolverError};
use std::sync::Arc;
use tokio::sync::Mutex;

pub struct MyResolver {
    // Validator information
    validator_id: ValidatorId,
    validators: Vec<ValidatorInfo>,

    // Networking
    p2p: Arc<P2P>,
    broadcast: Arc<Broadcast>,

    // State management
    state: Arc<Mutex<ResolverState>>,

    // Configuration
    config: ResolverConfig,
}

struct ResolverState {
    current_height: u64,
    current_view: u64,
    pending_proposals: HashMap<ProposalId, BlockProposal>,
    votes: HashMap<ProposalId, Vec<Vote>>,
    finalized_blocks: BTreeMap<u64, CommitProof>,
}

#[derive(Clone)]
pub struct ResolverConfig {
    // BFT parameters
    quorum_threshold: usize, // 2f+1
    max_validators: usize,

    // Timeout configuration
    base_timeout: Duration,
    timeout_increment: Duration,
    max_timeout: Duration,

    // Cache settings
    cache_capacity: usize,
    cache_ttl: Duration,
}
```

### Step 2: Resolver Trait 구현

```rust
#[async_trait]
impl Resolver for MyResolver {
    type Block = MyBlock;
    type Error = ResolverError;
    type Vote = BLSVote;
    type CommitProof = AggregatedProof;

    async fn propose(
        &self,
        height: u64,
        view: u64,
        block: Self::Block,
    ) -> Result<ProposalId, Self::Error> {
        // 1. Check if we are the leader
        let leader = self.get_leader(height, view);
        if leader != self.validator_id {
            return Err(ResolverError::NotLeader(height, view));
        }

        // 2. Validate block locally
        self.validate_block(&block).await?;

        // 3. Create proposal
        let proposal_id = ProposalId::new(height, view, block.hash());
        let proposal = BlockProposal {
            id: proposal_id,
            height,
            view,
            block: block.clone(),
            proposer: self.validator_id,
            timestamp: SystemTime::now(),
        };

        // 4. Store in state
        {
            let mut state = self.state.lock().await;
            state.pending_proposals.insert(proposal_id, proposal.clone());
            state.current_height = height;
            state.current_view = view;
        }

        // 5. Broadcast proposal
        self.broadcast.send(BroadcastMessage::BlockProposal(proposal)).await?;

        info!("Proposed block at height {}, view {}, id {:?}",
              height, view, proposal_id);

        Ok(proposal_id)
    }

    async fn vote(
        &self,
        proposal_id: ProposalId,
        block_hash: Hash,
    ) -> Result<Self::Vote, Self::Error> {
        // 1. Get proposal
        let proposal = {
            let state = self.state.lock().await;
            state.pending_proposals.get(&proposal_id)
                .cloned()
                .ok_or(ResolverError::ProposalNotFound(proposal_id))?
        };

        // 2. Verify block hash matches
        if proposal.block.hash() != block_hash {
            return Err(ResolverError::HashMismatch);
        }

        // 3. Validate proposal
        self.validate_proposal(&proposal).await?;

        // 4. Create and sign vote
        let vote_message = VoteMessage {
            proposal_id,
            height: proposal.height,
            view: proposal.view,
            block_hash,
            validator: self.validator_id,
        };

        let signature = self.sign_vote(&vote_message).await?;

        let vote = BLSVote {
            message: vote_message,
            signature,
        };

        // 5. Send vote to leader
        let leader = self.get_leader(proposal.height, proposal.view);
        self.p2p.send(leader, P2PMessage::Vote(vote.clone())).await?;

        // 6. Store our vote
        {
            let mut state = self.state.lock().await;
            state.votes.entry(proposal_id).or_insert_with(Vec::new).push(vote.clone());
        }

        info!("Voted for proposal {:?} at height {}", proposal_id, proposal.height);

        Ok(vote)
    }

    fn check_quorum(
        &self,
        proposal_id: ProposalId,
        votes: &[Self::Vote],
    ) -> Option<Self::CommitProof> {
        // 1. Check vote count
        if votes.len() < self.config.quorum_threshold {
            return None;
        }

        // 2. Verify all votes are for same proposal
        let first_vote = &votes[0];
        if !votes.iter().all(|v| v.message.proposal_id == proposal_id) {
            warn!("Votes for different proposals detected");
            return None;
        }

        // 3. Verify all signatures
        if !votes.iter().all(|v| self.verify_vote(v)) {
            warn!("Invalid vote signatures detected");
            return None;
        }

        // 4. Check for duplicates (same validator)
        let mut seen_validators = HashSet::new();
        for vote in votes {
            if !seen_validators.insert(vote.message.validator) {
                warn!("Duplicate vote from validator {:?}", vote.message.validator);
                return None;
            }
        }

        // 5. Aggregate BLS signatures
        let signatures: Vec<_> = votes.iter().map(|v| v.signature.clone()).collect();
        let aggregated_sig = bls::aggregate_signatures(&signatures)?;

        // 6. Create commit proof
        let commit_proof = AggregatedProof {
            proposal_id,
            height: first_vote.message.height,
            view: first_vote.message.view,
            block_hash: first_vote.message.block_hash,
            signature: aggregated_sig,
            validators: votes.iter().map(|v| v.message.validator).collect(),
        };

        info!("Quorum reached for proposal {:?}: {} votes",
              proposal_id, votes.len());

        Some(commit_proof)
    }

    async fn finalize(
        &self,
        block: Self::Block,
        commit_proof: Self::CommitProof,
    ) -> Result<(), Self::Error> {
        // 1. Final verification
        self.verify_commit_proof(&block, &commit_proof).await?;

        // 2. Check height ordering
        {
            let state = self.state.lock().await;
            let last_finalized = state.finalized_blocks.keys().last().copied().unwrap_or(0);
            if block.height() != last_finalized + 1 {
                return Err(ResolverError::InvalidHeight {
                    expected: last_finalized + 1,
                    got: block.height(),
                });
            }
        }

        // 3. Mark as finalized
        {
            let mut state = self.state.lock().await;
            state.finalized_blocks.insert(block.height(), commit_proof.clone());

            // Remove from pending
            state.pending_proposals.retain(|_, p| p.height > block.height());
            state.votes.retain(|id, _| {
                state.pending_proposals.contains_key(id)
            });
        }

        // 4. Broadcast commit proof
        self.broadcast.send(BroadcastMessage::CommitProof(commit_proof)).await?;

        info!("Finalized block at height {}", block.height());

        Ok(())
    }

    async fn view_change(
        &self,
        height: u64,
        view: u64,
        reason: ViewChangeReason,
    ) -> Result<u64, Self::Error> {
        info!("View change triggered at height {}, view {}: {:?}",
              height, view, reason);

        let next_view = view + 1;

        // 1. Create view change message
        let vc_message = ViewChangeMessage {
            height,
            from_view: view,
            to_view: next_view,
            reason,
            validator: self.validator_id,
            last_committed: self.get_last_committed_height().await,
        };

        let signature = self.sign_view_change(&vc_message).await?;
        let vc_vote = ViewChangeVote {
            message: vc_message,
            signature,
        };

        // 2. Broadcast view change vote
        self.broadcast.send(BroadcastMessage::ViewChange(vc_vote)).await?;

        // 3. Wait for quorum of view change votes
        let vc_quorum = self.collect_view_change_quorum(height, next_view).await?;

        // 4. Update state
        {
            let mut state = self.state.lock().await;
            state.current_view = next_view;

            // Clear pending proposals for old view
            state.pending_proposals.retain(|_, p| p.view >= next_view);
        }

        // 5. Update timeout (exponential backoff)
        self.update_timeout(next_view);

        // 6. New leader starts proposing
        let new_leader = self.get_leader(height, next_view);
        info!("View change complete: new view {}, new leader {:?}",
              next_view, new_leader);

        Ok(next_view)
    }

    fn get_leader(&self, height: u64, view: u64) -> ValidatorId {
        // Deterministic leader selection based on height and view
        let seed = self.compute_leader_seed(height, view);
        let total_stake: u64 = self.validators.iter().map(|v| v.stake).sum();

        // Stake-weighted selection
        let target = seed % total_stake;
        let mut cumulative = 0u64;

        for validator in &self.validators {
            cumulative += validator.stake;
            if cumulative > target {
                return validator.id;
            }
        }

        // Fallback
        self.validators[0].id
    }

    fn detect_equivocation(
        &self,
        vote_a: &Self::Vote,
        vote_b: &Self::Vote,
    ) -> Option<EquivocationEvidence> {
        // Check if same validator voted for different blocks at same (height, view)
        if vote_a.message.validator != vote_b.message.validator {
            return None; // Different validators
        }

        if vote_a.message.height != vote_b.message.height
            || vote_a.message.view != vote_b.message.view {
            return None; // Different height or view
        }

        if vote_a.message.block_hash == vote_b.message.block_hash {
            return None; // Same block (not equivocation)
        }

        // Equivocation detected!
        Some(EquivocationEvidence {
            validator: vote_a.message.validator,
            height: vote_a.message.height,
            view: vote_a.message.view,
            vote_a: vote_a.clone(),
            vote_b: vote_b.clone(),
        })
    }
}
```

## 2. Consumer 구현하기

```rust
pub struct MyConsumer {
    storage: Arc<Storage>,
    last_height: AtomicU64,
}

#[async_trait]
impl Consumer for MyConsumer {
    type Block = MyBlock;
    type Error = ConsumerError;

    async fn consume(
        &self,
        block: Self::Block,
        commit_proof: CommitProof,
    ) -> Result<(), Self::Error> {
        // 1. Verify again (defense in depth)
        self.verify(&block).await?;

        // 2. Execute transactions
        let results = self.storage.execute_block(&block).await?;

        // 3. Update state
        self.storage.commit_state(block.height()).await?;

        // 4. Update last height
        self.last_height.store(block.height(), Ordering::Release);

        // 5. Emit events
        self.emit_block_finalized(block, results).await?;

        info!("Consumed block at height {}", block.height());

        Ok(())
    }

    fn last_finalized_height(&self) -> u64 {
        self.last_height.load(Ordering::Acquire)
    }

    async fn verify(&self, block: &Self::Block) -> Result<(), Self::Error> {
        // 1. Verify block structure
        if block.transactions().is_empty() {
            return Err(ConsumerError::EmptyBlock);
        }

        // 2. Verify all transaction signatures
        for tx in block.transactions() {
            if !tx.verify_signature() {
                return Err(ConsumerError::InvalidTransaction(tx.hash()));
            }
        }

        // 3. Verify state root
        let computed_root = self.storage.compute_state_root(block).await?;
        if computed_root != block.state_root() {
            return Err(ConsumerError::StateRootMismatch);
        }

        Ok(())
    }
}
```

## 3. Consensus와 통합하기

```rust
pub struct ConsensusEngine {
    resolver: Arc<MyResolver>,
    consumer: Arc<MyConsumer>,
    collector: Arc<Collector>,
    shutdown: CancellationToken,
}

impl ConsensusEngine {
    pub async fn run(&self) -> Result<()> {
        // Spawn parallel tasks
        let propose_handle = self.spawn_propose_loop();
        let vote_handle = self.spawn_vote_loop();
        let finalize_handle = self.spawn_finalize_loop();

        // Wait for shutdown
        tokio::select! {
            _ = self.shutdown.cancelled() => {
                info!("Consensus engine shutting down");
            }
            result = propose_handle => {
                error!("Propose loop exited: {:?}", result);
            }
            result = vote_handle => {
                error!("Vote loop exited: {:?}", result);
            }
            result = finalize_handle => {
                error!("Finalize loop exited: {:?}", result);
            }
        }

        Ok(())
    }

    fn spawn_propose_loop(&self) -> JoinHandle<Result<()>> {
        let resolver = self.resolver.clone();
        let collector = self.collector.clone();
        let consumer = self.consumer.clone();

        tokio::spawn(async move {
            loop {
                let height = consumer.last_finalized_height() + 1;
                let view = 0u64;

                // Check if we are leader
                let leader = resolver.get_leader(height, view);
                if leader == resolver.validator_id {
                    // Propose block
                    match Self::propose_block(&resolver, &collector, height, view).await {
                        Ok(proposal_id) => {
                            info!("Proposed block: {:?}", proposal_id);
                        }
                        Err(e) => {
                            warn!("Failed to propose block: {:?}", e);
                        }
                    }
                }

                // Wait before next height
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
    }

    fn spawn_vote_loop(&self) -> JoinHandle<Result<()>> {
        let resolver = self.resolver.clone();

        tokio::spawn(async move {
            // Listen for proposals
            let mut proposal_rx = resolver.subscribe_proposals();

            while let Some(proposal) = proposal_rx.recv().await {
                // Vote for proposal
                match resolver.vote(proposal.id, proposal.block.hash()).await {
                    Ok(vote) => {
                        info!("Voted for proposal {:?}", proposal.id);
                    }
                    Err(e) => {
                        warn!("Failed to vote: {:?}", e);
                    }
                }
            }

            Ok(())
        })
    }

    fn spawn_finalize_loop(&self) -> JoinHandle<Result<()>> {
        let resolver = self.resolver.clone();
        let consumer = self.consumer.clone();

        tokio::spawn(async move {
            // Listen for commit proofs
            let mut commit_rx = resolver.subscribe_commits();

            while let Some((block, proof)) = commit_rx.recv().await {
                // Consume finalized block
                match consumer.consume(block.clone(), proof).await {
                    Ok(()) => {
                        info!("Consumed block at height {}", block.height());
                    }
                    Err(e) => {
                        error!("Failed to consume block: {:?}", e);
                    }
                }
            }

            Ok(())
        })
    }

    async fn propose_block(
        resolver: &Arc<MyResolver>,
        collector: &Arc<Collector>,
        height: u64,
        view: u64,
    ) -> Result<ProposalId> {
        // Get transactions from collector
        let txs = collector.get_ordered_transactions(1000).await?;

        // Build block
        let block = MyBlock::new(height, txs);

        // Propose
        resolver.propose(height, view, block).await
    }
}
```

## 4. Performance Tuning (성능 최적화)

### 4.1 Timeout 설정

```rust
impl ResolverConfig {
    pub fn for_network_conditions(latency: Duration) -> Self {
        // Base timeout = 10x network latency
        let base_timeout = latency * 10;

        Self {
            quorum_threshold: 3, // n=4, f=1
            max_validators: 100,
            base_timeout,
            timeout_increment: latency * 2,
            max_timeout: Duration::from_secs(30),
            cache_capacity: 1000,
            cache_ttl: Duration::from_secs(60),
        }
    }
}

// Usage:
let config = ResolverConfig::for_network_conditions(Duration::from_millis(50));
```

### 4.2 BLS 서명 최적화

```rust
// Parallel signature verification
async fn verify_votes_parallel(votes: &[Vote]) -> Vec<bool> {
    let futures: Vec<_> = votes
        .iter()
        .map(|vote| async move {
            vote.verify().await
        })
        .collect();

    futures::future::join_all(futures).await
}

// Batch aggregation
fn aggregate_signatures_batch(votes: &[Vote], batch_size: usize) -> AggregatedSignature {
    votes
        .chunks(batch_size)
        .map(|chunk| {
            let sigs: Vec<_> = chunk.iter().map(|v| v.signature.clone()).collect();
            bls::aggregate_signatures(&sigs)
        })
        .reduce(|a, b| bls::aggregate_signatures(&[a, b]))
        .expect("At least one signature")
}
```

### 4.3 Cache 최적화

```rust
// Use different cache strategies
pub enum CacheStrategy {
    LRU,        // Least Recently Used
    LFU,        // Least Frequently Used
    FIFO,       // First In First Out
    Adaptive,   // Dynamic based on access patterns
}

impl BlockCache {
    pub fn with_strategy(capacity: usize, strategy: CacheStrategy) -> Self {
        match strategy {
            CacheStrategy::LRU => Self::lru(capacity),
            CacheStrategy::LFU => Self::lfu(capacity),
            CacheStrategy::FIFO => Self::fifo(capacity),
            CacheStrategy::Adaptive => Self::adaptive(capacity),
        }
    }
}
```

### 4.4 Network 최적화

```rust
// Pipeline proposals and votes
impl MyResolver {
    async fn pipeline_consensus(&self) {
        // Don't wait for height h to finalize before proposing h+1
        tokio::join!(
            self.propose_height(100),
            self.vote_on_height(99),
            self.finalize_height(98),
        );
    }
}

// Compress large blocks
async fn broadcast_block_compressed(block: &Block) -> Result<()> {
    let serialized = bincode::serialize(block)?;
    let compressed = zstd::encode_all(&serialized[..], 3)?; // Level 3 compression

    // Broadcast compressed data
    broadcast.send(compressed).await?;
    Ok(())
}
```

## 5. Monitoring and Debugging (모니터링 및 디버깅)

### 5.1 Metrics

```rust
use prometheus::{Counter, Histogram, Gauge};

pub struct ResolverMetrics {
    proposals_total: Counter,
    votes_total: Counter,
    finalizations_total: Counter,
    view_changes_total: Counter,

    block_time: Histogram,
    vote_time: Histogram,
    finalization_time: Histogram,

    pending_proposals: Gauge,
    current_height: Gauge,
    current_view: Gauge,
}

impl MyResolver {
    fn record_proposal(&self) {
        self.metrics.proposals_total.inc();
        self.metrics.pending_proposals.inc();
    }

    fn record_finalization(&self, duration: Duration) {
        self.metrics.finalizations_total.inc();
        self.metrics.finalization_time.observe(duration.as_secs_f64());
        self.metrics.pending_proposals.dec();
    }
}
```

### 5.2 Logging

```rust
use tracing::{info, warn, error, debug, instrument};

impl MyResolver {
    #[instrument(skip(self, block), fields(height = block.height()))]
    async fn propose(&self, height: u64, view: u64, block: Block) -> Result<ProposalId> {
        debug!("Starting proposal for height {}, view {}", height, view);

        // ... propose logic ...

        info!("Successfully proposed block at height {}", height);
        Ok(proposal_id)
    }

    #[instrument(skip(self))]
    async fn view_change(&self, height: u64, view: u64, reason: ViewChangeReason) -> Result<u64> {
        warn!("View change triggered: height {}, view {}, reason {:?}",
              height, view, reason);

        // ... view change logic ...

        info!("View change complete: new view {}", next_view);
        Ok(next_view)
    }
}
```

### 5.3 Debugging Tools

```rust
// Debug state snapshot
impl MyResolver {
    pub async fn debug_snapshot(&self) -> DebugSnapshot {
        let state = self.state.lock().await;

        DebugSnapshot {
            current_height: state.current_height,
            current_view: state.current_view,
            pending_proposals: state.pending_proposals.len(),
            total_votes: state.votes.values().map(|v| v.len()).sum(),
            finalized_heights: state.finalized_blocks.keys().copied().collect(),
            validator_id: self.validator_id,
            is_leader: self.get_leader(state.current_height, state.current_view) == self.validator_id,
        }
    }
}

// Print consensus state
#[derive(Debug)]
pub struct DebugSnapshot {
    current_height: u64,
    current_view: u64,
    pending_proposals: usize,
    total_votes: usize,
    finalized_heights: Vec<u64>,
    validator_id: ValidatorId,
    is_leader: bool,
}
```

## 6. Testing

### 6.1 Unit Tests

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_happy_path() {
        // Setup
        let resolver = create_test_resolver();
        let height = 1;
        let view = 0;

        // Propose
        let block = create_test_block(height);
        let proposal_id = resolver.propose(height, view, block.clone()).await.unwrap();

        // Vote (simulate 3 validators)
        let votes = create_test_votes(proposal_id, 3);

        // Check quorum
        let commit_proof = resolver.check_quorum(proposal_id, &votes).unwrap();

        // Finalize
        resolver.finalize(block, commit_proof).await.unwrap();

        // Verify
        assert_eq!(resolver.last_finalized_height().await, height);
    }

    #[tokio::test]
    async fn test_view_change() {
        let resolver = create_test_resolver();

        // Trigger view change
        let new_view = resolver.view_change(1, 0, ViewChangeReason::Timeout).await.unwrap();

        assert_eq!(new_view, 1);
        assert!(resolver.get_timeout(1) > resolver.get_timeout(0));
    }

    #[tokio::test]
    async fn test_equivocation_detection() {
        let resolver = create_test_resolver();

        // Create two votes for different blocks at same height/view
        let vote_a = create_test_vote(1, 0, hash_a);
        let vote_b = create_test_vote(1, 0, hash_b);

        // Should detect equivocation
        let evidence = resolver.detect_equivocation(&vote_a, &vote_b);
        assert!(evidence.is_some());
    }
}
```

### 6.2 Integration Tests

```rust
#[tokio::test]
async fn test_full_consensus_round() {
    // Setup 4 validators
    let validators = create_test_validators(4);
    let resolvers: Vec<_> = validators.iter().map(|v| create_resolver(v)).collect();

    let height = 1;
    let view = 0;

    // Leader proposes
    let leader_idx = 0;
    let block = create_test_block(height);
    let proposal_id = resolvers[leader_idx].propose(height, view, block.clone()).await.unwrap();

    // All validators vote
    let mut votes = vec![];
    for resolver in &resolvers[1..] {
        let vote = resolver.vote(proposal_id, block.hash()).await.unwrap();
        votes.push(vote);
    }

    // Leader checks quorum and finalizes
    let commit_proof = resolvers[leader_idx].check_quorum(proposal_id, &votes).unwrap();
    resolvers[leader_idx].finalize(block.clone(), commit_proof.clone()).await.unwrap();

    // All validators finalize
    for resolver in &resolvers[1..] {
        resolver.finalize(block.clone(), commit_proof.clone()).await.unwrap();
    }

    // Verify all at same height
    for resolver in &resolvers {
        assert_eq!(resolver.last_finalized_height().await, height);
    }
}
```

## Summary

이 가이드에서 다룬 내용:

1. **Resolver Trait 구현**: 핵심 메서드 구현 패턴
2. **Consumer 구현**: 블록 소비 및 검증 로직
3. **Consensus 통합**: 전체 합의 엔진과의 통합
4. **Performance Tuning**: Timeout, BLS, Cache, Network 최적화
5. **Monitoring**: Metrics, Logging, Debugging 도구
6. **Testing**: Unit 및 Integration 테스트 전략

---

**참고**: [Code Analysis](./code-analysis.md)에서 더 자세한 구현 예제를 확인하세요.
