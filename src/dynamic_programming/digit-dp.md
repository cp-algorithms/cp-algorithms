---
tags:
  - Original
---

# Digit Dynamic Programming

Prerequisite knowledge: [Introduction to Dynamic Programming](intro-to-dp.md)

**Digit Dynamic Programming (Digit DP)** is a technique used to count (or sum) integers in a range $[L, R]$ that satisfy a certain property based on their digits, when $R$ is too large to iterate over directly (e.g., $R \le 10^{18}$ or even $R < 10^{10000}$ given as a string).

## Core Idea

Instead of counting valid integers in $[L, R]$ directly, we write a function $f(X)$ that counts valid integers in $[0, X]$. Then the answer for $[L, R]$ is:

$$\text{ans}(L, R) = \begin{cases} f(R) & \text{if } L = 0, \\ f(R) - f(L - 1) & \text{if } L > 0. \end{cases}$$

*(When $L$ and $R$ are huge strings, you can subtract $1$ from the decimal string $L$, or compute $f(R) - f(L)$ and separately check whether $L$ itself is valid.)*

To compute $f(X)$, we write $X$ in base $10$ as a string of $n$ digits $d_0 d_1 \dots d_{n-1}$ (from most significant to least significant) and build a valid $n$-digit number (possibly with leading zeros) one digit at a time from left to right.

## Standard State Representation

Most Digit DP problems use a recursive memoized function with these core parameters:

- `pos` ($0 \le \text{pos} \le n$): index of the current digit being chosen.
- `tight` (`0` or `1`): whether all digits chosen so far match the corresponding prefix of $X$.
  - If `tight == 1`, the current digit $d$ can only range from $0$ to $d_{\text{pos}}$, and `next_tight = (tight && d == d_pos)`.
  - If `tight == 0`, the prefix is already strictly smaller than the prefix of $X$, so the current digit can range freely from $0$ to $9$, and `next_tight` remains `0`.
- `started` (`0` or `1`, optional): whether we have already placed at least one non-zero digit.
  - This is essential whenever **leading zeros** behave differently from actual zero digits (for example, when forbidding adjacent equal digits like `00` in `"005"`, or when counting distinct digits).
- **Problem-specific state**: any extra information needed to check validity or compute the answer (e.g., current digit sum modulo $D$, previous digit, count of non-zero digits, or a bitmask of used digits).

The recursion counts each number once. After choosing `pos` digits, the prefix is at most the corresponding prefix of $X$, and `tight` records whether the two prefixes are still equal. If `tight` is $1$, the next digit ranges only up to the corresponding digit of $X$; otherwise, all digits from $0$ to $9$ are allowed. Every completion has exactly one next digit, so these branches partition the possible completions. Updating `tight` preserves the prefix condition. By induction on the remaining positions, the recursion counts every valid completion exactly once. At `pos == n`, no digits remain, and the base case counts that number if its final state satisfies the property. Leading zeros give each integer in $[0, X]$ a unique $n$-digit representation.

### Complexity

If the problem-specific state has $S$ possible values, there are $O(n \cdot S)$ distinct states (ignoring the constant factor of $2$ for `tight` and `started`), and each state transitions over at most $10$ digits. Thus, the time complexity is $O(10 \cdot n \cdot S) = O(n \cdot S)$.

!!! note "Memoizing across multiple queries"
    When `tight == 0`, the remaining subproblem depends only on the remaining length $n - \text{pos}$ and the other state variables, not on the specific upper bound $X$. In multi-query problems (such as answering many $[L, R]$ queries), indexing `pos` from the **least significant** digit (i.e., remaining digits) and memoizing only when `tight == 0` allows reusing the DP table across all queries.

## Example 1: Digit Sum Divisible by $D$

**Problem:** Given a non-negative integer $X$ (as a decimal string, possibly thousands of digits long) and an integer $D$ ($1 \le D \le 100$), count how many integers in $[0, X]$ have a digit sum divisible by $D$, modulo $10^9 + 7$.

Here leading zeros do not affect the sum of digits, so we do not need `started`. The state is `(pos, sum_mod, tight)`.

```{.cpp file=digit_dp_sum}
const int DIGIT_DP_MOD = 1000000007;

int count_digit_sum_div(const string& s, int D) {
    int n = (int)s.size();
    vector<vector<vector<int>>> memo(
        n, vector<vector<int>>(D, vector<int>(2, -1))
    );

    auto dfs = [&](auto& self, int pos, int sum_mod, int tight) -> int {
        if (pos == n)
            return sum_mod == 0 ? 1 : 0;
        int& res = memo[pos][sum_mod][tight];
        if (res != -1)
            return res;

        res = 0;
        int limit = tight ? (s[pos] - '0') : 9;
        for (int d = 0; d <= limit; d++) {
            int next_tight = (tight && d == limit) ? 1 : 0;
            res += self(self, pos + 1, (sum_mod + d) % D, next_tight);
            if (res >= DIGIT_DP_MOD)
                res -= DIGIT_DP_MOD;
        }
        return res;
    };

    return dfs(dfs, 0, 0, 1);
}
```

*(To count integers in $[1, X]$, subtract $1$ from the result, since $0$ has digit sum $0 \equiv 0 \pmod D$. Because the result is modulo $10^9 + 7$, normalize it as `(count - 1 + DIGIT_DP_MOD) % DIGIT_DP_MOD`.)*

## Example 2: No Two Adjacent Equal Digits (Handling Leading Zeros)

**Problem:** Given $L$ and $R$ ($0 \le L \le R \le 10^{18}$), count how many integers in $[L, R]$ have no two adjacent equal digits in their decimal representation.

If we did not track `started`, a number like `5` written with leading zeros (`005` for a 3-digit bound) would appear to have two adjacent `'0'` digits and be incorrectly rejected. Using `started`:

- While `started == 0` and `d == 0`, we are still in leading zeros, so `last` remains a sentinel (`10`) and `started` stays `0`.
- As soon as `d > 0`, `started` becomes `1` and `last` becomes `d`.
- Once `started == 1`, we forbid `d == last`.

```{.cpp file=digit_dp_no_adj}
long long count_no_adjacent_equal(long long n) {
    if (n < 0)
        return 0;
    string s = to_string(n);
    int len = (int)s.size();

    // memo[pos][last][tight][started]
    // last in [0..9], or 10 when started == 0
    long long memo[20][11][2][2];
    memset(memo, -1, sizeof(memo));

    auto dfs = [&](auto& self, int pos, int last, int tight, int started) -> long long {
        if (pos == len)
            return 1; // 0 is also counted once (when started stays 0)
        long long& res = memo[pos][last][tight][started];
        if (res != -1)
            return res;

        res = 0;
        int limit = tight ? (s[pos] - '0') : 9;
        for (int d = 0; d <= limit; d++) {
            if (started && d == last)
                continue;
            int next_tight = (tight && d == limit) ? 1 : 0;
            int next_started = (started || d != 0) ? 1 : 0;
            int next_last = next_started ? d : 10;
            res += self(self, pos + 1, next_last, next_tight, next_started);
        }
        return res;
    };

    return dfs(dfs, 0, 10, 1, 0);
}
```

The answer for $[L, R]$ is then `count_no_adjacent_equal(R) - count_no_adjacent_equal(L - 1)`.

## Practice Problems

* [CSES - Counting Numbers](https://cses.fi/problemset/task/2220)
* [AtCoder DP Contest - S: Digit Sum](https://atcoder.jp/contests/dp/tasks/dp_s)
* [Codeforces - Magic Numbers](https://codeforces.com/problemset/problem/628/D)
* [Codeforces - Classy Numbers](https://codeforces.com/problemset/problem/1036/C)
