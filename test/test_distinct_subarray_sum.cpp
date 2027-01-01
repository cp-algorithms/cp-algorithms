#include <cassert>
#include <numeric>
#include <set>
#include <vector>
using namespace std;

#include "distinct_subarray_sum.h"

long long brute_force(const vector<int>& a) {
    long long total = 0;
    for (int l = 0; l < (int)a.size(); ++l) {
        set<int> values;
        for (int r = l; r < (int)a.size(); ++r) {
            values.insert(a[r]);
            total += values.size();
        }
    }
    return total;
}

void check_arrays(vector<int>& a, int pos, int alphabet) {
    if (pos == (int)a.size()) {
        assert(distinct_subarray_sum(a) == brute_force(a));
        return;
    }
    for (int x = 0; x < alphabet; ++x) {
        a[pos] = x;
        check_arrays(a, pos + 1, alphabet);
    }
}

int main() {
    assert(distinct_subarray_sum({0, 1, 0}) == 9);
    for (int n = 1; n <= 8; ++n) {
        vector<int> a(n);
        check_arrays(a, 0, n < 3 ? n : 3);
    }

    const int n = 200000;
    vector<int> a(n, n - 1);
    assert(distinct_subarray_sum(a) == 1LL * n * (n + 1) / 2);

    // With all values distinct, each subarray contributes its length.
    iota(a.begin(), a.end(), 0);
    assert(distinct_subarray_sum(a) == 1LL * n * (n + 1) * (n + 2) / 6);
}
