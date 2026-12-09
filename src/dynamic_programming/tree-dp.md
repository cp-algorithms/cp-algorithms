---
tags:
  - Original
---

# Dynamic Programming on Trees

Prerequisite knowledge: [Introduction to Dynamic Programming](intro-to-dp.md), [Depth First Search](../graph/depth-first-search.md)

A **tree** is a connected undirected graph with $n$ vertices and $n - 1$ edges, meaning it contains no cycles. When we choose any vertex as the **root**, every non-root vertex has a unique parent and zero or more children, turning the tree into a directed acyclic hierarchy.

This hierarchical structure makes trees natural for dynamic programming: the solution for the subtree rooted at vertex $u$ depends only on the solutions for the subtrees of $u$'s children. We can compute all DP states in a single post-order [DFS](../graph/depth-first-search.md), typically in $O(n)$ time.

## Subtree DP

In the most common pattern, we fix an arbitrary root (e.g. vertex $0$) and define $\text{dp}[u][\dots]$ as the optimal value (or count) for the subtree rooted at $u$. During DFS, after processing every child $v$ of $u$, we combine $\text{dp}[v]$ into $\text{dp}[u]$.

### Example: Maximum Independent Set on a Tree

**Problem:** Given a tree with $n$ vertices, choose the largest possible subset of vertices such that no two chosen vertices share an edge.

For each vertex $u$, we define two states over its subtree:

- $\text{dp}[u][0]$: maximum independent set size in the subtree of $u$ when $u$ is **not** chosen.
- $\text{dp}[u][1]$: maximum independent set size in the subtree of $u$ when $u$ **is** chosen.

For each child $v$ of $u$:
- If $u$ is **not** chosen, child $v$ may either be chosen or not chosen:

$$\text{dp}[u][0] = \sum_{v \in \text{children}(u)} \max(\text{dp}[v][0], \text{dp}[v][1]).$$

- If $u$ **is** chosen, none of its children can be chosen:

$$\text{dp}[u][1] = 1 + \sum_{v \in \text{children}(u)} \text{dp}[v][0].$$

*(To solve the weighted version where vertex $u$ has weight $w_u$, replace $1$ with $w_u$. To count the number of valid colorings instead, as in [AtCoder DP Contest - P: Independent Set](https://atcoder.jp/contests/dp/tasks/dp_p), replace $\max$ with addition and summation over children with multiplication.)*

```{.cpp file=tree_dp_independent_set}
int max_independent_set(int n, const vector<vector<int>>& adj) {
    vector<array<int, 2>> dp(n, {0, 0});

    auto dfs = [&](auto& self, int u, int p) -> void {
        dp[u][0] = 0;
        dp[u][1] = 1;
        for (int v : adj[u]) {
            if (v == p)
                continue;
            self(self, v, u);
            dp[u][0] += max(dp[v][0], dp[v][1]);
            dp[u][1] += dp[v][0];
        }
    };

    dfs(dfs, 0, -1);
    return max(dp[0][0], dp[0][1]);
}
```

**Complexity:** $O(n)$ time and $O(n)$ memory, since each vertex and edge is visited once.

### Tree Knapsack / Merging Subtrees

In some problems, the state at vertex $u$ depends on a parameter bounded by the subtree size (for example, choosing $k$ vertices in the subtree, or tracking distances up to $k$ from $u$). Merging two child DP arrays of sizes $s_u$ and $s_v$ takes $O(s_u \cdot s_v)$ time.

Even though a naive bound looks like $O(n^3)$, bounding the loop indices to the current subtree sizes makes the total work across the entire tree $O(n^2)$: each pair of vertices $(x, y)$ contributes $O(1)$ work at most once, at their [lowest common ancestor](../graph/lca.md). When merging maps or sets instead of fixed-size arrays, merging the smaller container into the larger one (*small-to-large*) yields $O(n \log n)$ or $O(n \log^2 n)$ complexity (see [Disjoint Set Union — Small-to-Large](../data_structures/disjoint_set_union.md#union-by-size-rank)).

## Rerooting Technique (All-Roots Tree DP)

Sometimes we need to compute an answer assuming **every** vertex $u \in \{0, \dots, n-1\}$ is the root of the tree. Running a separate $O(n)$ DFS from each vertex would take $O(n^2)$ time. The **rerooting technique** computes the answer for all $n$ roots in $O(n)$ total time using two DFS passes:

1. **First DFS (bottom-up):** Root the tree at $0$ and compute the subtree DP values `down[u]` for every vertex $u$.
2. **Second DFS (top-down):** Maintain the answer when the tree is rooted at $u$, and transition from parent $u$ to child $v$ by removing $v$'s subtree contribution from $u$ and adding $u$'s remaining contribution (everything outside $v$'s subtree) into $v$.

### Example: Sum of Distances from Every Vertex

**Problem:** Given a tree of $n$ vertices, for every vertex $u$, compute $\sum_{x=0}^{n-1} \operatorname{dist}(u, x)$.

In the first DFS rooted at $0$, compute for each $u$:
- $\text{sz}[u]$: number of vertices in the subtree of $u$.
- $\text{ans}[0]$ (initially stored in `down[u]`): sum of distances from $u$ to all vertices in its subtree:

$$\text{down}[u] = \sum_{v \in \text{children}(u)} (\text{down}[v] + \text{sz}[v]).$$

Now suppose we already know the full answer $\text{ans}[u]$ when the tree is rooted at $u$, and we move the root along an edge $(u, v)$ to child $v$:
- Every vertex inside $v$'s subtree ($\text{sz}[v]$ vertices) gets $1$ step **closer** to the root.
- Every vertex outside $v$'s subtree ($n - \text{sz}[v]$ vertices) gets $1$ step **farther** from the root.

Therefore:

$$\text{ans}[v] = \text{ans}[u] - \text{sz}[v] + (n - \text{sz}[v]) = \text{ans}[u] + n - 2 \cdot \text{sz}[v].$$

```{.cpp file=tree_dp_reroot}
vector<long long> sum_of_distances(int n, const vector<vector<int>>& adj) {
    vector<int> sz(n, 0);
    vector<long long> ans(n, 0);

    auto dfs1 = [&](auto& self, int u, int p) -> void {
        sz[u] = 1;
        for (int v : adj[u]) {
            if (v == p)
                continue;
            self(self, v, u);
            sz[u] += sz[v];
            ans[u] += ans[v] + sz[v];
        }
    };

    auto dfs2 = [&](auto& self, int u, int p) -> void {
        for (int v : adj[u]) {
            if (v == p)
                continue;
            ans[v] = ans[u] + n - 2LL * sz[v];
            self(self, v, u);
        }
    };

    dfs1(dfs1, 0, -1);
    dfs2(dfs2, 0, -1);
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
