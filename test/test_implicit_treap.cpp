#include <algorithm>
#include <cassert>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <random>
#include <vector>
using namespace std;

#include "implicit_treap.h"

void check(pitem &t, const vector<long long>& a) {
    assert(cnt(t) == (int)a.size());
    if (a.empty()) return;
    assert(minimum(t) == *min_element(a.begin(), a.end()));
    for (int i = 0; i < (int)a.size(); i++) {
        assert(range_min(t, i, i) == a[i]);
    }
}

void test_pending_updates() {
    pitem t = new item(2, 10);
    merge(t, t, new item(4, 5));
    range_add(t, 0, 1, 3000000000LL);
    merge(t, t, new item(-7, 1));
    reverse(t, 0, 1);
    check(t, {3000000004LL, 3000000002LL, -7});

    pitem l, r;
    range_add(t, 0, 2, -3);
    split(t, l, r, 1);
    merge(t, r, l);
    check(t, {2999999999LL, -10, 3000000001LL});

    split(t, l, r, 0);
    assert(!l);
    split(r, l, r, 3);
    assert(!r);
    while (l) {
        pitem first;
        split(l, first, l, 1);
        delete first;
    }

    t = new item(LLONG_MAX, 1);
    assert(range_min(t, 0, 0) == LLONG_MAX);
    range_add(t, 0, 0, -1);
    reverse(t, 0, 0);
    assert(range_min(t, 0, 0) == LLONG_MAX - 1);
    delete t;
}

void test_random_operations() {
    mt19937_64 rng(42);
    pitem t = nullptr;
    vector<long long> a;

    for (int step = 0; step < 5000; step++) {
        int n = a.size();
        int op = rng() % 6;
        if (n == 0 || (op == 0 && n < 100)) {
            int pos = rng() % (n + 1);
            long long value = (long long)(rng() % 21) - 10;
            pitem l, r;
            split(t, l, r, pos);
            merge(t, l, new item(value, rng()));
            merge(t, t, r);
            a.insert(a.begin() + pos, value);
        } else {
            int l = rng() % n, r = rng() % n;
            if (l > r) swap(l, r);
            if (op == 1) {
                pitem t1, t2, t3;
                split(t, t1, t2, l);
                split(t2, t2, t3, 1);
                delete t2;
                merge(t, t1, t3);
                a.erase(a.begin() + l);
            } else if (op == 2) {
                long long d = (long long)(rng() % 21) - 10;
                range_add(t, l, r, d);
                for (int i = l; i <= r; i++) a[i] += d;
            } else if (op == 3) {
                reverse(t, l, r);
                reverse(a.begin() + l, a.begin() + r + 1);
            } else if (op == 4) {
                assert(range_min(t, l, r) == *min_element(a.begin() + l, a.begin() + r + 1));
            } else {
                pitem t1, t2;
                split(t, t1, t2, l);
                merge(t, t2, t1);
                rotate(a.begin(), a.begin() + l, a.end());
            }
        }
        assert(cnt(t) == (int)a.size());
        if (t) assert(minimum(t) == *min_element(a.begin(), a.end()));
        if (step % 50 == 0) check(t, a);
    }
    check(t, a);
    while (t) {
        pitem first;
        split(t, first, t, 1);
        delete first;
    }
}

int main() {
    test_pending_updates();
    test_random_operations();
}
