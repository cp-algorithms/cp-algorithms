#include <cassert>
#include <cstring>
#include <string>
#include <vector>
using namespace std;

#include "digit_dp_sum.h"
#include "digit_dp_no_adj.h"

static int brute_digit_sum_div(int n, int D) {
    int ans = 0;
    for (int x = 0; x <= n; x++) {
        int s = 0, t = x;
        while (t > 0) {
            s += t % 10;
            t /= 10;
        }
        if (s % D == 0)
            ans++;
    }
    return ans;
}

static bool has_no_adj_equal(long long x) {
    string s = to_string(x);
    for (size_t i = 1; i < s.size(); i++) {
        if (s[i] == s[i - 1])
            return false;
    }
    return true;
}

static long long brute_no_adj(long long n) {
    long long ans = 0;
    for (long long x = 0; x <= n; x++) {
        if (has_no_adj_equal(x))
            ans++;
    }
    return ans;
}

int main() {
    for (int D : {1, 2, 3, 5, 9, 17}) {
        for (int n : {0, 1, 9, 10, 19, 99, 100, 321, 1000, 2345}) {
            assert(count_digit_sum_div(to_string(n), D) == brute_digit_sum_div(n, D));
        }
    }

    // Every number in [0, 10^50] has a digit sum divisible by 1.
    string big = "1" + string(50, '0');
    long long expected = 1;
    for (int i = 0; i < 50; i++)
        expected = expected * 10 % DIGIT_DP_MOD;
    assert(count_digit_sum_div(big, 1) == (expected + 1) % DIGIT_DP_MOD);

    for (long long n : {0LL, 1LL, 9LL, 10LL, 11LL, 12LL, 99LL, 100LL, 101LL, 110LL, 222LL, 1050LL}) {
        assert(count_no_adjacent_equal(n) == brute_no_adj(n));
    }
    assert(count_no_adjacent_equal(-1) == 0);

    // Range [10, 105]
    long long range_dp = count_no_adjacent_equal(105) - count_no_adjacent_equal(9);
    long long range_brute = brute_no_adj(105) - brute_no_adj(9);
    assert(range_dp == range_brute);

    return 0;
}
