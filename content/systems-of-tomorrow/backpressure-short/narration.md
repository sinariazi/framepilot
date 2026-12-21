# Backpressure: How Systems Prevent Overload

Planned 60 seconds, five authored scenes (four visual compositions, including one continuous mechanism), English. Actual speech and captions measured by Studio.

## Why queues grow (10 s)

Imagine a photo app sending five image jobs per second, while its worker removes only two. Without admission control, three extra jobs join the backlog every second.

## Four waiting slots (12 s)

Instead, give this photo app a queue with four waiting slots. Two jobs arrive while the worker is busy. Two more arrive, filling the last two slots.

## Wait, drain, resume (14 s)

The next producer must wait when it tries to add another job. When the worker removes a job, one slot opens. Now the paused producer can enqueue its job.

## A bounded async queue (15 s)

In Python, create an async queue with four waiting slots. Await put to add a job to the queue. If it is full, that call waits until space becomes available.

## What is actually bounded? (9 s)

Only waiting items inside this queue are bounded. Waiting producers and in-flight work still need limits, deadlines, or load shedding.
