---
tags:
  - Original
---

# Dynamic Programming on Trees

Prerequisite knowledge: [Introduction to Dynamic Programming](intro-to-dp.md), [Depth First Search](../graph/depth-first-search.md)

A **tree** is a connected undirected graph with $n$ vertices and $n - 1$ edges, meaning it contains no cycles. When we choose any vertex as the **root**, every non-root vertex has a unique parent and zero or more children, turning the tree into a directed acyclic hierarchy.

This hierarchical structure makes trees natural for dynamic programming: the solution for the subtree rooted at vertex $u$ depends only on the solutions for the subtrees of $u$'s children. For constant-time transitions, an iterative traversal that processes children before parents computes all states in $O(n)$ time.

## Subtree DP

In the most common pattern, we fix an arbitrary root (e.g. vertex $0$) and define $\text{dp}[u][\dots]$ as the optimal value (or count) for the subtree rooted at $u$. We build a parent array and a root-first traversal order iteratively, then process the order in reverse so each child's state is ready before its parent.

### Example: Maximum Independent Set on a Tree

**Problem:** Given a tree with $n$ vertices, choose the largest possible subset of vertices such that no two chosen vertices share an edge.

For each vertex $u$, we define two states over its subtree:

- $\text{dp}[u][0]$: maximum independent set size in the subtree of $u$ when $u$ is **not** chosen.
- $\text{dp}[u][1]$: maximum independent set size in the subtree of $u$ when $u$ **is** chosen.

We prove the recurrences by induction on the subtree height. A leaf has $\text{dp}[u][0] = 0$ and $\text{dp}[u][1] = 1$. For a non-leaf, fixing whether $u$ is chosen removes every edge from $u$ to its children. The child subtrees have no edges between them, so each child can be optimized independently. If $u$ is not chosen, each child contributes the better of its two states. If $u$ is chosen, every child must be unchosen, so each child contributes its state with $u$ unchosen.

For each child $v$ of $u$:
- If $u$ is **not** chosen, child $v$ may either be chosen or not chosen:

$$\text{dp}[u][0] = \sum_{v \in \text{children}(u)} \max(\text{dp}[v][0], \text{dp}[v][1]).$$

- If $u$ **is** chosen, none of its children can be chosen:

$$\text{dp}[u][1] = 1 + \sum_{v \in \text{children}(u)} \text{dp}[v][0].$$

*(To solve the weighted version where vertex $u$ has weight $w_u$, replace $1$ with $w_u$. To count independent sets, define $\text{cnt}[u][0]$ and $\text{cnt}[u][1]$ analogously. The two recurrences are

$$\text{cnt}[u][0] = \prod_{v \in \text{children}(u)} (\text{cnt}[v][0] + \text{cnt}[v][1]),$$
$$\text{cnt}[u][1] = \prod_{v \in \text{children}(u)} \text{cnt}[v][0].$$

The empty product gives $1$ for a leaf. Use the required exact or modular integer type, as in [AtCoder DP Contest - P: Independent Set](https://atcoder.jp/contests/dp/tasks/dp_p).)*

```{.cpp file=tree_dp_independent_set}
int max_independent_set(int n, const vector<vector<int>>& adj) {
    vector<array<int, 2>> dp(n, {0, 0});
    vector<int> parent(n, -1), order;
    order.reserve(n);
    order.push_back(0);

    for (size_t i = 0; i < order.size(); i++) {
        int u = order[i];
        for (int v : adj[u]) {
            if (v == parent[u])
                continue;
            parent[v] = u;
            order.push_back(v);
        }
    }

    for (int i = n - 1; i >= 0; i--) {
        int u = order[i];
        dp[u][0] = 0;
        dp[u][1] = 1;
        for (int v : adj[u]) {
            if (parent[v] != u)
                continue;
            dp[u][0] += max(dp[v][0], dp[v][1]);
            dp[u][1] += dp[v][0];
        }
    }

    return max(dp[0][0], dp[0][1]);
}
```

**Complexity:** $O(n)$ time and $O(n)$ memory, since each vertex and edge is visited once.

### Tree Knapsack / Merging Subtrees

In some problems, the state at vertex $u$ depends on a parameter bounded by the subtree size (for example, choosing $k$ vertices in the subtree, or tracking distances up to $k$ from $u$). Merging two child DP arrays of sizes $s_u$ and $s_v$ takes $O(s_u \cdot s_v)$ time.

Even though a naive bound looks like $O(n^3)$, bounding the loop indices to the current subtree sizes makes the total work across the entire tree $O(n^2)$: each pair of vertices $(x, y)$ contributes $O(1)$ work at most once, at their [lowest common ancestor](../graph/lca.md). When merging maps or sets instead of fixed-size arrays, merging the smaller container into the larger one (*small-to-large*) yields $O(n \log n)$ or $O(n \log^2 n)$ complexity. A related idea appears in [union by size for disjoint set union](../data_structures/disjoint_set_union.md#union-by-size-rank).

## Rerooting Technique (All-Roots Tree DP)

Sometimes we need to compute an answer assuming **every** vertex $u \in \{0, \dots, n-1\}$ is the root of the tree. Running a separate $O(n)$ DFS from each vertex would take $O(n^2)$ time. When each edge's transition and state combination take $O(1)$ time, rerooting computes all answers in $O(n)$ time: an iterative root-first traversal records parents and order, then a bottom-up pass computes subtree states and a top-down pass propagates the answers.

1. **Bottom-up pass:** Root the tree at $0$ and compute the subtree DP values `down[u]` for every vertex $u$.
2. **Top-down pass:** Maintain the answer when the tree is rooted at $u$, and transition from parent $u$ to child $v$ by removing $v$'s subtree contribution from $u$ and adding $u$'s remaining contribution (everything outside $v$'s subtree) into $v$.

### Example: Sum of Distances from Every Vertex

**Problem:** Given a tree of $n$ vertices, for every vertex $u$, compute $\sum_{x=0}^{n-1} \operatorname{dist}(u, x)$.

In the bottom-up pass rooted at $0$, compute for each $u$:
- $\text{sz}[u]$: number of vertices in the subtree of $u$.
- $\text{down}[u]$: sum of distances from $u$ to all vertices in its subtree:

$$\text{down}[u] = \sum_{v \in \text{children}(u)} (\text{down}[v] + \text{sz}[v]).$$

Now suppose we already know the full answer $\text{ans}[u]$ when the tree is rooted at $u$, and we move the root along an edge $(u, v)$ to child $v$:
- Every vertex inside $v$'s subtree ($\text{sz}[v]$ vertices) gets $1$ step **closer** to the root.
- Every vertex outside $v$'s subtree ($n - \text{sz}[v]$ vertices) gets $1$ step **farther** from the root.

Therefore:

$$\text{ans}[v] = \text{ans}[u] - \text{sz}[v] + (n - \text{sz}[v]) = \text{ans}[u] + n - 2 \cdot \text{sz}[v].$$

```{.cpp file=tree_dp_reroot}
vector<long long> sum_of_distances(int n, const vector<vector<int>>& adj) {
    vector<int> parent(n, -1), order;
    order.reserve(n);
    order.push_back(0);

    for (size_t i = 0; i < order.size(); i++) {
        int u = order[i];
        for (int v : adj[u]) {
            if (v == parent[u])
                continue;
            parent[v] = u;
            order.push_back(v);
        }
    }

    vector<int> sz(n);
    vector<long long> down(n, 0);
    vector<long long> ans(n, 0);

    for (int i = n - 1; i >= 0; i--) {
        int u = order[i];
        sz[u] = 1;
        for (int v : adj[u]) {
            if (parent[v] != u)
                continue;
            sz[u] += sz[v];
            down[u] += down[v] + sz[v];
        }
    }

    ans[0] = down[0];
    for (int u : order) {
        for (int v : adj[u]) {
            if (parent[v] != u)
                continue;
            ans[v] = ans[u] + n - 2LL * sz[v];
        }
    }
    return ans;
}
```

!!! tip "Non-invertible transitions in rerooting"
    In the distance-sum example, subtracting `v`'s contribution from `u` was easy because addition is invertible. When the merge operation is **not** invertible (such as taking $\max$ over children, or multiplying modulo a non-prime $M$), store the prefix and suffix combinations of `u`'s children so that the "everything except child `v`" contribution can be computed in $O(1)$ per child without division or subtraction.

## Practice Problems

* [CSES - Subordinates](https://cses.fi/problemset/task/1674)
* [CSES - Tree Matching](https://cses.fi/problemset/task/1130)
* [AtCoder DP Contest - P: Independent Set](https://atcoder.jp/contests/dp/tasks/dp_p)
* [CSES - Tree Distances I](https://cses.fi/problemset/task/1132)
* [CSES - Tree Distances II](https://cses.fi/problemset/task/1133)
* [Codeforces - Distance in Tree](https://codeforces.com/problemset/problem/161/D)
* [Codeforces - Tree Painting](https://codeforces.com/problemset/problem/1187/E)
* [AtCoder DP Contest - V: Subtree](https://atcoder.jp/contests/dp/tasks/dp_v)
