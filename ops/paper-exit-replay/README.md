# Offline paper exit comparison

This module is an offline experiment, with no production callers, credentials,
data fetches, new schedule, or order support. It compares the same recorded paper
entry against holding and three fixed exit policies. It does not label any policy
validated, and the clustered counts are descriptive, not a significance test.

The grid is fixed at 12:00, 13:00, 13:45, 14:15 and 14:40 elapsed. It is independent
of which rows arrived. After entry, each planned mark must have exactly one
matching contract/window quote with observation and receipt times, under or at
six seconds old, a two-sided book, sufficient displayed depth, and a validated
side-aware probability known by the mark. A final official outcome must match the
same contract and window. Accepted quotes are indicative only: displayed depth
does not guarantee a fill. The input supplies the exit fee scenario separately,
tied to the side, price and size; no fee rate or rounding regime is assumed.

Use complete paths for the paired result; pending, partial and unscorable paths
are not losses or fills. Unpaired settled hold performance is shown separately
so missingness isn't hidden. Use the same entries to compare fee scenarios.
Policy parameters are fixed illustrative research choices, not a recommendation.
Existing checkpoints without source timestamp, receipt time, sufficient depth or
validated probability cannot be reconstructed into eligible paths.
