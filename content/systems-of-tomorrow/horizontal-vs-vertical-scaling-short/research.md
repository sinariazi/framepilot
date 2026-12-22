# Horizontal vs. Vertical Scaling: Which Solves Your Bottleneck?

Checked 2026-12-22. Original illustrative examples; no measured benchmark.

- [Azure Architecture Center: design to scale out](https://learn.microsoft.com/azure/architecture/guide/design-principles/scale-out) — Adding instances can help a scalable request workload; a backend database bottleneck persists.
- [Microsoft Azure Well-Architected: scaling strategy](https://learn.microsoft.com/en-us/azure/well-architected/reliability/scaling) — Scaling should target the constrained component; shared dependency limits and instance affinity matter. 100 and 150 requests/s and core counts are invented teaching assumptions, not measured data. Assuming every request uses the DB and no other constraint: min(200,150)=150.
