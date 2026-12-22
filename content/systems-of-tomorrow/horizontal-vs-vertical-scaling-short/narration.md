# Horizontal vs. Vertical Scaling: Which Solves Your Bottleneck?

Michael / en-us / 1.0×. Planned 60 seconds; 135 approximate spoken words; actual duration from media preparation.

## horizontal-vs-vertical-scaling-01 — 12.1 s (27 words)

Your server is overloaded, so you can make it bigger or add another one. But those choices only help if they address the resource that is saturated.

## horizontal-vs-vertical-scaling-02 — 12.1 s (27 words)

Vertical scaling adds resources to the same machine. For example, upgrading from two processor cores to four may help a compute bound service, within its machine limits.

## horizontal-vs-vertical-scaling-03 — 11.2 s (25 words)

Horizontal scaling runs more instances instead. A load balancer can spread incoming requests across both application servers, if either server can handle the same request.

## horizontal-vs-vertical-scaling-04 — 12.1 s (27 words)

Suppose each server can process a hundred requests per second, but their shared database can handle only a hundred and fifty. Two servers cannot remove that limit.

## horizontal-vs-vertical-scaling-05 — 12.5 s (29 words)

Measure the bottleneck before scaling. For a busy processor, add compute; for a saturated database, address the database first. Would you scale up or scale out your own application?
