#include <algorithm>
#include <array>
#include <cassert>
#include <queue>
#include <utility>
#include <vector>
using namespace std;

#include "tree_dp_independent_set.h"
#include "tree_dp_reroot.h"

static int brute_independent_set(int n, const vector<pair<int, int>>& edges) {
    int best = 0;
    for (int mask = 0; mask < (1 << n); mask++) {
        bool ok = true;
        for (auto e : edges) {
            if (((mask >> e.first) & 1) && ((mask >> e.second) & 1)) {
                ok = false;
                break;
            }
        }
        if (ok) {
            int cnt = 0;
            for (int i = 0; i < n; i++)
                cnt += (mask >> i) & 1;
            best = max(best, cnt);
        }
    }
    return best;
}

static vector<long long> brute_sum_of_distances(int n, const vector<vector<int>>& adj) {
    vector<long long> res(n, 0);
    for (int s = 0; s < n; s++) {
        vector<int> dist(n, -1);
        queue<int> q;
        dist[s] = 0;
        q.push(s);
        while (!q.empty()) {
            int u = q.front();
            q.pop();
            res[s] += dist[u];
            for (int v : adj[u]) {
                if (dist[v] == -1) {
                    dist[v] = dist[u] + 1;
                    q.push(v);
                }
            }
        }
    }
    return res;
}

int main() {
    vector<pair<int, vector<pair<int, int>>>> trees = {
        {1, {}},
        {2, {{0, 1}}},
        {5, {{0, 1}, {0, 2}, {0, 3}, {0, 4}}}, // star
        {6, {{0, 1}, {1, 2}, {2, 3}, {3, 4}, {4, 5}}}, // path
        {7, {{0, 1}, {0, 2}, {1, 3}, {1, 4}, {2, 5}, {2, 6}}}, // binary tree
        {9, {{0, 1}, {1, 2}, {1, 3}, {3, 4}, {0, 5}, {5, 6}, {6, 7}, {6, 8}}}
    };

    for (auto& tr : trees) {
        int n = tr.first;
        const auto& edges = tr.second;
        vector<vector<int>> adj(n);
        for (auto e : edges) {
            adj[e.first].push_back(e.second);
            adj[e.second].push_back(e.first);
        }

        assert(max_independent_set(n, adj) == brute_independent_set(n, edges));
        assert(sum_of_distances(n, adj) == brute_sum_of_distances(n, adj));
    }

    const int n = 100000;
    vector<vector<int>> path(n);
    for (int u = 1; u < n; u++) {
        path[u - 1].push_back(u);
        path[u].push_back(u - 1);
    }

    assert(max_independent_set(n, path) == (n + 1) / 2);
    vector<long long> path_distances = sum_of_distances(n, path);
    for (int u = 0; u < n; u++) {
        long long left = 1LL * u * (u + 1) / 2;
        long long right = 1LL * (n - u - 1) * (n - u) / 2;
        assert(path_distances[u] == left + right);
    }

    return 0;
}
