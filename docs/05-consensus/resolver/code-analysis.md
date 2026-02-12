# Resolver Code Analysis (코드 분석)

이 문서는 Resolver primitive의 코드 구조, 핵심 trait, 그리고 구현 패턴을 분석합니다.

## 아키텍처 개요

Resolver는 다음 컴포넌트로 구성됩니다:

```
resolver/
├── traits/
│   ├── Resolver trait     (핵심 인터페이스)
│   └── Consumer trait     (블록 소비자)
├── implementation/
│   ├── p2p_resolver      (P2P 기반 해결)
│   ├── leader_election   (리더 선출 로직)
│   └── view_change       (뷰 변경 처리)
├── cache/
│   └── block_cache       (블록 캐싱 전략)
└── types/
    ├── block_proposal    (블록 제안 타입)
    ├── vote              (투표 타입)
    └── commit_proof      (최종화 증명)
```

## Core Traits

### Resolver Trait

Resolver trait은 블록 해결의 핵심 인터페이스를 정의합니다.

```rust
/// Resolver trait: 블록 최종화 및 순서 결정
pub trait Resolver: Send + Sync + 'static {
    /// Block type that will be resolved
    type Block: Block;

    /// Error type for resolution failures
    type Error: Error + Send + Sync;

    /// Vote type (signature + validator info)
    type Vote: Vote;

    /// Commit proof (aggregated signatures)
    type CommitProof: CommitProof;

    /// Propose a new block at the given height and view
    ///
    /// # Arguments
    /// * `height` - Block height
    /// * `view` - Current view number (increments on timeout)
    /// * `block` - Block to propose
    ///
    /// # Returns
    /// * `Ok(proposal_id)` - Unique proposal identifier
    /// * `Err(error)` - Proposal failed (not leader, invalid block, etc.)
    async fn propose(
        &self,
        height: u64,
        view: u64,
        block: Self::Block,
    ) -> Result<ProposalId, Self::Error>;

    /// Vote for a block proposal
    ///
    /// # Arguments
    /// * `proposal_id` - Proposal to vote for
    /// * `block_hash` - Hash of the block being voted for
    ///
    /// # Returns
    /// * `Ok(vote)` - Signed vote
    /// * `Err(error)` - Voting failed (invalid proposal, timeout, etc.)
    async fn vote(
        &self,
        proposal_id: ProposalId,
        block_hash: Hash,
    ) -> Result<Self::Vote, Self::Error>;

    /// Check if a block has reached quorum (2f+1 votes)
    ///
    /// # Arguments
    /// * `proposal_id` - Proposal identifier
    /// * `votes` - Collection of votes received
    ///
    /// # Returns
    /// * `Some(commit_proof)` - Quorum reached, block can be finalized
    /// * `None` - Not enough votes yet
    fn check_quorum(
        &self,
        proposal_id: ProposalId,
        votes: &[Self::Vote],
    ) -> Option<Self::CommitProof>;

    /// Finalize a block with commit proof
    ///
    /// # Arguments
    /// * `block` - Block to finalize
    /// * `commit_proof` - Proof that 2f+1 validators agreed
    ///
    /// # Effects
    /// * Block becomes immutable
    /// * State transitions are applied
    /// * Next height can begin
    async fn finalize(
        &self,
        block: Self::Block,
        commit_proof: Self::CommitProof,
    ) -> Result<(), Self::Error>;

    /// Trigger view change (timeout or leader failure)
    ///
    /// # Arguments
    /// * `height` - Current height
    /// * `view` - Current view (will increment to view+1)
    /// * `reason` - Why view change is triggered
    ///
    /// # Effects
    /// * New leader is elected
    /// * Timeout is increased
    /// * State is recovered
    async fn view_change(
        &self,
        height: u64,
        view: u64,
        reason: ViewChangeReason,
    ) -> Result<u64, Self::Error>; // Returns new view number

    /// Get current leader for given height and view
    ///
    /// # Arguments
    /// * `height` - Block height
    /// * `view` - View number
    ///
    /// # Returns
    /// * `ValidatorId` - Deterministically chosen leader
    fn get_leader(&self, height: u64, view: u64) -> ValidatorId;

    /// Detect equivocation (double signing)
    ///
    /// # Arguments
    /// * `vote_a` - First vote
    /// * `vote_b` - Second vote
    ///
    /// # Returns
    /// * `Some(evidence)` - Equivocation detected, slash evidence
    /// * `None` - No equivocation
    fn detect_equivocation(
        &self,
        vote_a: &Self::Vote,
        vote_b: &Self::Vote,
    ) -> Option<EquivocationEvidence>;
}
```

### Consumer Trait

Consumer는 해결된 블록을 소비(처리)하는 인터페이스입니다.

```rust
/// Consumer trait: 최종화된 블록 처리
pub trait Consumer: Send + Sync + 'static {
    /// Block type to consume
    type Block: Block;

    /// Error type
    type Error: Error + Send + Sync;

    /// Consume a finalized block
    ///
    /// # Arguments
    /// * `block` - Finalized block
    /// * `commit_proof` - Proof of finalization
    ///
    /// # Effects
    /// * Execute transactions
    /// * Update state
    /// * Emit events
    /// * Notify application layer
    async fn consume(
        &self,
        block: Self::Block,
        commit_proof: CommitProof,
    ) -> Result<(), Self::Error>;

    /// Get the last finalized height
    ///
    /// # Returns
    /// * `height` - Last successfully finalized block height
    fn last_finalized_height(&self) -> u64;

    /// Verify block before consumption
    ///
    /// # Arguments
    /// * `block` - Block to verify
    ///
    /// # Returns
    /// * `Ok(())` - Block is valid
    /// * `Err(error)` - Block is invalid
    async fn verify(&self, block: &Self::Block) -> Result<(), Self::Error>;
}
```

## P2P-Based Resolution Implementation

### Leader Election

Leader election은 deterministic하고 Byzantine-resilient해야 합니다.

```rust
/// Deterministic leader election
pub struct LeaderElection {
    validators: Vec<ValidatorId>,
    weights: Vec<u64>, // Stake-weighted
}

impl LeaderElection {
    /// Elect leader for given height and view
    pub fn elect(&self, height: u64, view: u64) -> ValidatorId {
        // Deterministic selection based on:
        // 1. Height (changes every block)
        // 2. View (changes on timeout)
        // 3. Validator weights (stake)

        let seed = Self::compute_seed(height, view);
        let total_weight: u64 = self.weights.iter().sum();

        // Weighted random selection (deterministic)
        let target = seed % total_weight;
        let mut cumulative = 0u64;

        for (i, &weight) in self.weights.iter().enumerate() {
            cumulative += weight;
            if cumulative > target {
                return self.validators[i];
            }
        }

        // Fallback (should never happen)
        self.validators[0]
    }

    fn compute_seed(height: u64, view: u64) -> u64 {
        // Cryptographic hash for randomness
        use blake3::hash;
        let input = format!("{}-{}", height, view);
        let hash = hash(input.as_bytes());
        u64::from_le_bytes(hash.as_bytes()[0..8].try_into().unwrap())
    }
}
```

### Vote Collection and Aggregation

```rust
/// Vote aggregator: BLS signature 집계
pub struct VoteAggregator {
    votes: HashMap<ProposalId, Vec<Vote>>,
    threshold: usize, // 2f+1
}

impl VoteAggregator {
    /// Add a vote to the aggregator
    pub fn add_vote(&mut self, proposal_id: ProposalId, vote: Vote) -> bool {
        // 1. Verify signature
        if !vote.verify() {
            return false;
        }

        // 2. Check for equivocation
        if self.is_equivocation(&vote) {
            self.report_slash(&vote);
            return false;
        }

        // 3. Add to collection
        self.votes.entry(proposal_id).or_insert_with(Vec::new).push(vote);

        // 4. Check if quorum reached
        self.has_quorum(proposal_id)
    }

    /// Aggregate BLS signatures
    pub fn aggregate(&self, proposal_id: ProposalId) -> Option<AggregatedSignature> {
        let votes = self.votes.get(&proposal_id)?;

        if votes.len() < self.threshold {
            return None;
        }

        // BLS signature aggregation: O(n) → O(1)
        let signatures: Vec<_> = votes.iter().map(|v| v.signature()).collect();
        Some(bls::aggregate_signatures(&signatures))
    }

    fn is_equivocation(&self, vote: &Vote) -> bool {
        // Check if validator already voted for different block
        // at same (height, view)
        self.votes.values().flatten().any(|existing| {
            existing.validator() == vote.validator()
                && existing.height() == vote.height()
                && existing.view() == vote.view()
                && existing.block_hash() != vote.block_hash()
        })
    }
}
```

### View Change Handler

```rust
/// View change manager
pub struct ViewChangeManager {
    current_view: AtomicU64,
    timeout_base: Duration,
    timeout_increment: Duration,
    view_change_votes: Mutex<HashMap<u64, Vec<ViewChangeVote>>>,
}

impl ViewChangeManager {
    /// Trigger view change
    pub async fn trigger_view_change(
        &self,
        height: u64,
        reason: ViewChangeReason,
    ) -> Result<u64> {
        let current = self.current_view.load(Ordering::Acquire);
        let next_view = current + 1;

        // 1. Broadcast ViewChange message
        let vote = ViewChangeVote::new(height, next_view, reason);
        self.broadcast_view_change(vote).await?;

        // 2. Wait for 2f+1 ViewChange votes
        let quorum = self.collect_view_change_quorum(height, next_view).await?;

        // 3. Update view
        self.current_view.store(next_view, Ordering::Release);

        // 4. Increase timeout
        self.update_timeout(next_view);

        // 5. Elect new leader
        let new_leader = self.elect_leader(height, next_view);

        info!("View change completed: view {} -> {}, new leader: {:?}",
              current, next_view, new_leader);

        Ok(next_view)
    }

    fn update_timeout(&self, view: u64) {
        // Linear backoff: timeout grows with view number
        // Prevents repeated timeouts in slow network conditions
        let new_timeout = self.timeout_base + self.timeout_increment * (view as u32);
        // Store in configuration
    }

    async fn collect_view_change_quorum(
        &self,
        height: u64,
        view: u64,
    ) -> Result<Vec<ViewChangeVote>> {
        let mut votes = self.view_change_votes.lock().unwrap();
        let key = Self::view_key(height, view);

        loop {
            let current_votes = votes.entry(key).or_insert_with(Vec::new);

            if current_votes.len() >= self.quorum_size() {
                return Ok(current_votes.clone());
            }

            // Wait for more votes
            drop(votes); // Release lock
            tokio::time::sleep(Duration::from_millis(100)).await;
            votes = self.view_change_votes.lock().unwrap();
        }
    }
}
```

## Caching Strategies

### Block Cache

블록 캐싱은 네트워크 지연과 재전송을 최소화합니다.

```rust
/// Block cache: 최근 블록과 투표 저장
pub struct BlockCache {
    // Recent blocks (height -> block)
    blocks: LruCache<u64, Block>,

    // Pending proposals (proposal_id -> proposal)
    proposals: HashMap<ProposalId, BlockProposal>,

    // Votes by proposal (proposal_id -> votes)
    votes: HashMap<ProposalId, Vec<Vote>>,

    // Finalized blocks (height -> commit_proof)
    finalized: BTreeMap<u64, CommitProof>,

    // Cache configuration
    capacity: usize,
    ttl: Duration,
}

impl BlockCache {
    pub fn new(capacity: usize, ttl: Duration) -> Self {
        Self {
            blocks: LruCache::new(capacity),
            proposals: HashMap::new(),
            votes: HashMap::new(),
            finalized: BTreeMap::new(),
            capacity,
            ttl,
        }
    }

    /// Cache a block proposal
    pub fn cache_proposal(&mut self, proposal: BlockProposal) {
        let height = proposal.height();
        self.blocks.put(height, proposal.block().clone());
        self.proposals.insert(proposal.id(), proposal);
    }

    /// Cache a vote
    pub fn cache_vote(&mut self, proposal_id: ProposalId, vote: Vote) {
        self.votes.entry(proposal_id).or_insert_with(Vec::new).push(vote);
    }

    /// Get block by height
    pub fn get_block(&mut self, height: u64) -> Option<&Block> {
        self.blocks.get(&height)
    }

    /// Get all votes for a proposal
    pub fn get_votes(&self, proposal_id: ProposalId) -> Option<&Vec<Vote>> {
        self.votes.get(&proposal_id)
    }

    /// Mark block as finalized
    pub fn mark_finalized(&mut self, height: u64, proof: CommitProof) {
        self.finalized.insert(height, proof);

        // Prune old entries
        self.prune_old_entries(height);
    }

    fn prune_old_entries(&mut self, current_height: u64) {
        // Keep only recent blocks (e.g., last 100)
        let cutoff = current_height.saturating_sub(100);

        self.blocks.iter().filter(|(h, _)| **h < cutoff).count();
        self.finalized.retain(|h, _| *h >= cutoff);

        // Remove finalized proposals
        self.proposals.retain(|_, p| p.height() >= cutoff);
        self.votes.retain(|id, _| {
            self.proposals.get(id).map(|p| p.height() >= cutoff).unwrap_or(false)
        });
    }
}
```

### Pull-based Resolution

데이터 누락 시 피어로부터 pull합니다.

```rust
/// Data resolver: 누락된 데이터 요청
pub struct DataResolver {
    p2p: Arc<P2P>,
    cache: Arc<Mutex<BlockCache>>,
}

impl DataResolver {
    /// Resolve a block by hash (pull from peers)
    pub async fn resolve_block(&self, hash: Hash) -> Result<Block> {
        // 1. Check local cache first
        if let Some(block) = self.check_cache(hash) {
            return Ok(block);
        }

        // 2. Request from multiple peers (Byzantine resilience)
        let peers = self.p2p.get_connected_peers();
        let requests: Vec<_> = peers.iter()
            .take(3) // Request from 3 peers
            .map(|peer| self.request_block(peer, hash))
            .collect();

        // 3. Wait for first valid response
        let blocks = futures::future::join_all(requests).await;

        // 4. Verify hash matches
        for result in blocks {
            if let Ok(block) = result {
                if block.hash() == hash {
                    // Cache and return
                    self.cache_block(block.clone());
                    return Ok(block);
                }
            }
        }

        Err(Error::BlockNotFound(hash))
    }

    async fn request_block(&self, peer: &PeerId, hash: Hash) -> Result<Block> {
        let request = BlockRequest { hash };
        let response = self.p2p.request(peer, request).await?;
        Ok(response.block)
    }
}
```

## Integration with Consensus

Resolver와 Consensus의 상호작용:

```rust
/// Consensus engine integration
pub struct ConsensusEngine {
    resolver: Arc<dyn Resolver>,
    consumer: Arc<dyn Consumer>,
    collector: Arc<Collector>,
}

impl ConsensusEngine {
    /// Main consensus loop
    pub async fn run(&self) -> Result<()> {
        loop {
            // 1. Get next height
            let height = self.consumer.last_finalized_height() + 1;
            let view = 0u64;

            // 2. Check if we are leader
            let leader = self.resolver.get_leader(height, view);
            if leader == self.our_validator_id() {
                // We are leader: propose block
                self.propose_block(height, view).await?;
            }

            // 3. Wait for proposal (with timeout)
            match timeout(Duration::from_secs(5), self.wait_for_proposal(height, view)).await {
                Ok(proposal) => {
                    // 4. Vote for proposal
                    let vote = self.resolver.vote(proposal.id(), proposal.hash()).await?;
                    self.broadcast_vote(vote).await?;

                    // 5. If leader, collect votes
                    if leader == self.our_validator_id() {
                        self.collect_and_finalize(proposal).await?;
                    }
                }
                Err(_) => {
                    // Timeout: trigger view change
                    self.resolver.view_change(height, view, ViewChangeReason::Timeout).await?;
                }
            }
        }
    }

    async fn propose_block(&self, height: u64, view: u64) -> Result<()> {
        // 1. Get transactions from collector
        let txs = self.collector.get_block_transactions().await?;

        // 2. Build block
        let block = Block::new(height, txs);

        // 3. Propose via resolver
        let proposal_id = self.resolver.propose(height, view, block).await?;

        info!("Proposed block at height {}, proposal {}", height, proposal_id);
        Ok(())
    }

    async fn collect_and_finalize(&self, proposal: BlockProposal) -> Result<()> {
        // Collect votes until quorum
        let votes = self.collect_votes(proposal.id()).await?;

        // Check quorum
        if let Some(commit_proof) = self.resolver.check_quorum(proposal.id(), &votes) {
            // Finalize block
            self.resolver.finalize(proposal.block(), commit_proof.clone()).await?;

            // Notify consumer
            self.consumer.consume(proposal.block(), commit_proof).await?;

            info!("Finalized block at height {}", proposal.height());
        }

        Ok(())
    }
}
```

## Performance Optimizations

### 1. BLS Signature Aggregation

```rust
// O(n) signatures → O(1) aggregated signature
let aggregated = bls::aggregate(&signatures);

// Verification: O(1) instead of O(n)
assert!(bls::verify_aggregated(&aggregated, &message, &public_keys));
```

### 2. Parallel Vote Processing

```rust
// Process votes concurrently
let vote_futures: Vec<_> = incoming_votes
    .iter()
    .map(|vote| async move {
        vote.verify().await
    })
    .collect();

let verified_votes = futures::join_all(vote_futures).await;
```

### 3. Optimistic Fast Path

```rust
// Skip view change if leader is responsive
if self.is_optimistic_path() {
    // Single-phase commit (no prepare phase)
    self.fast_commit(block).await?;
} else {
    // Full two-phase commit
    self.prepare_commit(block).await?;
}
```

## Error Handling

```rust
#[derive(Debug, Error)]
pub enum ResolverError {
    #[error("Not the leader for height {0} view {1}")]
    NotLeader(u64, u64),

    #[error("Invalid block proposal: {0}")]
    InvalidProposal(String),

    #[error("Timeout waiting for quorum")]
    QuorumTimeout,

    #[error("Equivocation detected: validator {0}")]
    Equivocation(ValidatorId),

    #[error("View change failed: {0}")]
    ViewChangeFailed(String),

    #[error("Network error: {0}")]
    Network(#[from] NetworkError),
}
```

## Testing Considerations

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_leader_election_deterministic() {
        let election = LeaderElection::new(vec![...]);

        // Same height/view → same leader
        let leader1 = election.elect(100, 0);
        let leader2 = election.elect(100, 0);
        assert_eq!(leader1, leader2);
    }

    #[tokio::test]
    async fn test_quorum_formation() {
        let mut aggregator = VoteAggregator::new(4); // n=4, f=1, threshold=3

        // Add votes
        aggregator.add_vote(proposal_id, vote1);
        aggregator.add_vote(proposal_id, vote2);
        assert!(!aggregator.has_quorum(proposal_id));

        aggregator.add_vote(proposal_id, vote3);
        assert!(aggregator.has_quorum(proposal_id)); // 3 votes = quorum
    }

    #[tokio::test]
    async fn test_view_change() {
        let manager = ViewChangeManager::new(...);

        // Trigger view change
        let new_view = manager.trigger_view_change(100, ViewChangeReason::Timeout).await.unwrap();

        assert_eq!(new_view, 1);
        assert!(manager.get_timeout(new_view) > manager.get_timeout(0));
    }
}
```

## Summary

Resolver의 핵심 구현 요소:

- **Traits**: `Resolver`, `Consumer` 인터페이스 정의
- **Leader Election**: Deterministic, stake-weighted 선출
- **Vote Aggregation**: BLS signature 집계로 O(n) → O(1)
- **View Change**: Timeout 기반 리더 전환
- **Caching**: 블록과 투표의 효율적 캐싱
- **P2P Resolution**: Pull 기반 데이터 복구

---

**다음**: [Practical Guide](./practical-guide.md)에서 실제 구현 방법을 확인하세요.
