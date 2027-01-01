---
tags:
  - Original
---

# Probability and expected value

We choose a nonempty subarray uniformly at random. How many distinct values does it contain on average?

The array $a$ has $1 \leq n \leq 200\,000$ entries, each an integer from $0$ to $n-1$.
Even if we can count the distinct values in a given subarray in constant time, there are too many subarrays to visit.
Instead, we will count how often each value contributes to the answer. This takes $O(n)$ time.

## Averaging over outcomes

Consider $a = [0,1,0]$. We number positions from $0$ and include both endpoints of a subarray $[l,r]$.
Each pair of endpoints is a separate **outcome**, even when two pairs give the same sequence of values.
For each value we write $1$ if it appears in the subarray and $0$ otherwise.

| $[l,r]$ | Subarray | Has $0$ | Has $1$ | Count |
|:-------:|:--------:|:-------:|:-------:|:-----:|
| $[0,0]$ | $[0]$     | 1 | 0 | 1 |
| $[0,1]$ | $[0,1]$   | 1 | 1 | 2 |
| $[0,2]$ | $[0,1,0]$ | 1 | 1 | 2 |
| $[1,1]$ | $[1]$     | 0 | 1 | 1 |
| $[1,2]$ | $[1,0]$   | 1 | 1 | 2 |
| $[2,2]$ | $[0]$     | 1 | 0 | 1 |

An **event** is a set of outcomes. Its probability is the sum of their probabilities.
Uniform sampling gives each row probability $1/6$, so the probability of seeing $0$ is $5/6$.

A **random variable** assigns a number to each outcome. Let $X$ count the distinct values.
Its **expected value** is the average weighted by the outcome probabilities.
In our example the last column contains three ones and three twos, so

$$
E[X] = \frac{3}{6} \cdot 1 + \frac{3}{6} \cdot 2 = \frac{3}{2}.
$$

The expectation need not be a possible value of $X$.

## Linearity of expectation

We could also average the two columns marked “Has” separately and add the results.
Each of these columns is an **indicator**. The indicator $I_A$ of an event $A$ equals $1$ when $A$ occurs and $0$ otherwise.
Its expectation is exactly $P(A)$, the probability of $A$.
For our array we get $5/6 + 4/6 = 3/2$.

Why does this work even when the outcomes have different probabilities?
Let $\Omega$ be the finite set of outcomes and let $P(w)$ be the probability of outcome $w$.
These probabilities are nonnegative and sum to $1$.
For any two random variables $X$ and $Y$ on this set,

$$
\begin{aligned}
E[X+Y] &= \sum_{w\in\Omega} P(w) (X(w)+Y(w)) \\
       &= \sum_{w\in\Omega} P(w) X(w) + \sum_{w\in\Omega} P(w) Y(w) \\
       &= E[X]+E[Y].
\end{aligned}
$$

We can repeat this argument for any finite sum. A constant factor also comes out of the sum, so $E[cX] = cE[X]$ for any constant $c$.
These two properties give **linearity of expectation**.

We never assumed the events were independent.
Two events $A$ and $B$ are independent if $P(A \cap B) = P(A)P(B)$.
In our table both values occur in $3$ of the $6$ rows, yet $(5/6)(4/6) \ne 3/6$.

### Counting events versus testing whether any occur

Adding the probabilities gives the expected **number** of events that occur.
If we want the probability that **at least one** occurs, the same sum gives an upper bound.
For events $A_1,\ldots,A_k$, every outcome in the union contributes at least $1$ to the sum of their indicators.
Taking expectations gives the **union bound**

$$
P\left(\bigcup_{j=1}^k A_j\right) \leq \sum_{j=1}^k P(A_j).
$$

In the example every subarray contains $0$ or $1$, so the probability of the union is $1$.
The sum $3/2$ counts the rows containing both values twice.
[Inclusion-exclusion](inclusion-exclusion.md#the-formulation-in-terms-of-probability-theory) corrects for this overlap.

## Counting each value once per subarray

We now need the number of subarrays containing each value.
Simply adding the counts for its occurrences would count both zeros in $[0,1,0]$.
Instead, we credit a value to its **first occurrence in the chosen subarray**.

For example, the zero at position $2$ gets credit for $[1,2]$ and $[2,2]$.
It gets no credit for $[0,2]$, since that subarray already contains the zero at position $0$.

Let $p_i$ be the previous position of $a_i$, or $-1$ if this is its first occurrence in the array.
Position $i$ gets credit exactly when

$$
p_i < l \leq i \leq r < n.
$$

The subarray must contain $i$ and start after the previous occurrence.
There are $i-p_i$ choices for $l$ and $n-i$ choices for $r$.
Every pair of choices works. Dividing by the total number $n(n+1)/2$ of nonempty subarrays gives the probability that $i$ gets credit.

Each distinct value in a subarray gives credit to exactly one position.
Summing the corresponding indicator expectations gives

$$
E[X] = \frac{\sum_{i=0}^{n-1}(i-p_i)(n-i)}{n(n+1)/2}.
$$

For $[0,1,0]$ the numerator is $1\cdot 3 + 2\cdot 2 + 2\cdot 1 = 9$, as in the table.

### Implementation

We return the numerator so that the caller can keep the answer exact.
The denominator in C++ is `1LL * n * (n + 1) / 2`.
The numerator is at most $n$ times the denominator, which fits in a signed 64-bit integer under the stated bounds.
An individual product can exceed the range of a signed 32-bit integer, so we widen before multiplying.

```{.cpp file=distinct_subarray_sum}
long long distinct_subarray_sum(const vector<int>& a) {
    int n = a.size();
    vector<int> last(n, -1);
    long long total = 0;
    for (int i = 0; i < n; ++i) {
        total += 1LL * (i - last[a[i]]) * (n - i);
        last[a[i]] = i;
    }
    return total;
}
```

Before processing position $i$, `last` stores the latest position of each value in the prefix of length $i$.
We read $p_i$ before overwriting it. Initializing the table and scanning the array take $O(n)$ time and $O(n)$ space.
