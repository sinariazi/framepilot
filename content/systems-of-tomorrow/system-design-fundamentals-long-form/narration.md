# System Design Fundamentals: From One Server to Millions of Users

Systems of Tomorrow · English · 1920 × 1080 · 30 fps · 900 s planned · Kokoro af_sarah at 1×. Planned times, not measured chapters.

## 01 — The design problem

### sd-01 — A photo that won't load

Planned start 0.0 s · 14.4 s · 38 words (target 38, range 35–41)

A photograph has gone viral on our fictional sharing service. The page opens, the caption appears, but the image stays blank. A minute ago everything worked. Now thousands of people are waiting for the same photograph. What broke?

### sd-02 — Begin with the user

Planned start 14.4 s · 12.7 s · 33 words (target 34, range 31–37)

Before choosing technology, define the three jobs our product must do. Upload a picture. See pictures from accounts you follow. Delete your own pictures. We will not build recommendations, chat, or advertising today.

### sd-03 — What success means

Planned start 27.1 s · 15.2 s · 40 words (target 40, range 36–44)

A feed should return within a chosen latency target. An accepted upload should survive ordinary infrastructure failure. Deleting a private picture must stop unauthorized access. These are different promises, and each requires a different measurement rather than one green light.

### sd-04 — Architecture is a decision process

Planned start 42.3 s · 15.4 s · 41 words (target 41, range 37–45)

Do not begin with fashionable components. Start with constraints: how much traffic arrives, what data must be retained, when a result must be visible, and what a failure is allowed to destroy. Each extra component should solve one of these problems.

## 02 — Estimate the load

### sd-05 — Turn a million into requests

Planned start 57.7 s · 13.4 s · 35 words (target 36, range 33–39)

Suppose a million people are active daily. Each opens twenty pictures. That is twenty million image views per day. Divide by the day's seconds for roughly two hundred thirty views per second. These are assumptions.

### sd-06 — Peak traffic changes everything

Planned start 71.1 s · 13.8 s · 36 words (target 37, range 34–40)

That average is not capacity planning. Imagine peak arrivals at five times the average. Now the peak is about eleven hundred fifty views each second. Leave headroom. The important question is where that headroom actually exists.

### sd-07 — Bytes are another budget

Planned start 84.9 s · 17.5 s · 47 words (target 47, range 43–51)

Suppose each delivered picture weighs two hundred kilobytes. Twenty million daily views would move roughly four terabytes of image data. If every image instead weighed two megabytes, the same activity transfers forty terabytes. Request count has not changed at all, yet bandwidth demand is ten times larger.

### sd-08 — Storage accumulates

Planned start 102.4 s · 17.2 s · 46 words (target 46, range 42–50)

Suppose people upload a hundred thousand originals every day, at two megabytes each. That adds two hundred gigabytes a day before thumbnails, replicas, or deleted files. In thirty days we retain about six terabytes if nothing is removed. Storage is a stock; requests are a flow.

### sd-09 — Measure before multiplying

Planned start 119.6 s · 13.4 s · 35 words (target 36, range 33–39)

Record the assumptions, units, and peak factor. Measure a representative workload. A rough calculation can reveal whether a problem belongs to compute, network, or storage. It cannot tell you the throughput of an untested server.

## 03 — The first working system

### sd-10 — One process, one database

Planned start 133.0 s · 13.8 s · 36 words (target 37, range 34–40)

A browser sends a request to an application server. The server queries a database for the caption and file location. It returns a result. Requests, code, and durable records have separate responsibilities even when deployed together.

### sd-11 — Two different data shapes

Planned start 146.8 s · 18.2 s · 49 words (target 49, range 45–53)

A photograph is a large binary object. Its owner, time, visibility, and object key are small queryable records. Store the bytes where large objects can be retrieved efficiently, and the metadata where transactions and indexes make sense. The record points to the object; it is not the photograph itself.

### sd-12 — The first database schema

Planned start 165.0 s · 18.3 s · 49 words (target 49, range 45–53)

Begin with a photo identifier, an owner identifier, a created timestamp, and the object key. Add the visibility state that determines who may read it. An index on the owner and creation time supports listing that owner's newest photos. The table gives us a clear place to enforce ownership.

### sd-13 — Read and write are not symmetrical

Planned start 183.3 s · 17.9 s · 48 words (target 48, range 44–52)

People view photographs much more often than they upload them in our example. Reads can frequently be served from a reusable copy. Writes must assign an identity and save authoritative state. Treating every operation as the same expensive database call makes the busy path unnecessarily difficult to scale.

### sd-14 — One server is enough until it is not

Planned start 201.2 s · 18.6 s · 50 words (target 50, range 45–55)

With a low request rate, one server can be the right choice. It is cheaper to operate and easier to debug. The risk is that its limits are shared by all requests, and a failure can interrupt the service. Do not distribute everything simply because multiple servers look more impressive.

## 04 — Scale the application

### sd-15 — Vertical or horizontal?

Planned start 219.8 s · 18.9 s · 51 words (target 50, range 45–55)

A bigger machine might provide more processing power and memory without changing the architecture. Adding interchangeable machines instead requires a routing layer and state that is not trapped in a single process. Both techniques can be useful. Choose based on measured limits, operating cost, and the consequences of losing a machine.

### sd-16 — Distribute the requests

Planned start 238.7 s · 18.3 s · 49 words (target 49, range 45–53)

Place a load balancer in front of several application instances. The next requests can go to different eligible servers, while the browser sees one endpoint. A good routing policy considers what it can observe. It cannot magically make a slow shared database faster, so we keep that limitation visible.

### sd-17 — Sessions cannot live on one server

Planned start 257.0 s · 17.9 s · 48 words (target 48, range 44–52)

Imagine a user signs in on the first instance. The next request goes to the second. If authentication state lives only inside the first process, that next request may be rejected. Keep authoritative session state outside interchangeable instances, or validate a suitably protected token using shared trust configuration.

### sd-18 — Capacity with a safety margin

Planned start 274.9 s · 17.5 s · 47 words (target 47, range 43–51)

Suppose a test finds that each instance can handle four hundred requests per second at an acceptable latency. Three instances achieve twelve hundred only under ideal independent scaling. If we need to survive one failed instance at a peak of eleven hundred fifty, three are not enough.

### sd-19 — The layer underneath

Planned start 292.4 s · 16.9 s · 45 words (target 45, range 41–49)

Four instances give us a little more room in this example. But a database connection pool, a shared lock, or a saturated network link can cap the whole system. Measure application latency and dependency behavior while increasing load. The first exhausted resource sets the limit.

## 05 — Make media delivery cheap

### sd-20 — Do not return the largest file

Planned start 309.3 s · 14.1 s · 37 words (target 37, range 34–40)

Our original photograph may be several megabytes. The feed tile needs only a small rendition. A wide desktop view might need a larger one. Create a few renditions so clients request only needed pixels. Keep the original.

### sd-21 — The image path is different

Planned start 323.4 s · 18.3 s · 49 words (target 49, range 45–53)

Instead of sending every image through the application server, a client can request an authorized media URL. The application still decides whether the user may see it, but image delivery is separated from metadata processing. This reduces unnecessary work on the server that handles feed logic and account operations.

### sd-22 — The content delivery network

Planned start 341.7 s · 14.7 s · 39 words (target 39, range 36–42)

A content delivery network can keep copies of public photographs closer to users. On a cache miss the edge retrieves the object from its origin. On a cache hit it can return a reusable copy without that origin trip.

### sd-23 — Cache hits reduce origin traffic

Planned start 356.4 s · 16.6 s · 44 words (target 44, range 40–48)

Return to the eleven hundred fifty peak image views per second. If nine out of ten requests are served from an edge, roughly one hundred fifteen still reach the origin. This depends on the actual hit rate. A newly viral photo can start cold.

### sd-24 — Cache only what may be reused

Planned start 373.0 s · 18.2 s · 49 words (target 49, range 45–53)

A public photograph and a private photograph cannot share the same careless cache rule. If authorization matters, the delivery policy must prevent unauthorized reuse. Use an appropriate access mechanism, cache key, expiration, and invalidation strategy. A signed URL with an expiry is not a general guarantee of immediate revocation.

## 06 — Feed reads and stale data

### sd-25 — The expensive feed query

Planned start 391.2 s · 17.9 s · 48 words (target 48, range 44–52)

A feed often lists recent photos from accounts that a person follows. As the number of followed accounts grows, repeatedly rebuilding that list can become expensive. First examine the query and its indexes. Only add a cache or materialized result if the actual access pattern benefits from it.

### sd-26 — Cache-aside, through one key

Planned start 409.1 s · 20.4 s · 55 words (target 54, range 49–59)

A cache can keep frequently reused feed metadata. For an eligible read, the application checks the cache. If the key is missing, it fetches the authoritative record. The result comes back to the application, which populates the cache. The next lookup may reuse the value while it remains fresh enough for that particular product requirement.

### sd-27 — When the cache lies by omission

Planned start 429.5 s · 18.6 s · 50 words (target 50, range 45–55)

Suppose a user changes a caption. The authoritative database now has the new value, while an older cached value may still exist. Choose a freshness policy. Updating the database and invalidating a cache are separate operations, and any gap between them has consequences. A deletion needs especially careful access enforcement.

### sd-28 — A hot key can stampede

Planned start 448.1 s · 18.6 s · 50 words (target 50, range 45–55)

Suppose a hugely popular feed entry expires while many requests arrive. If every request independently fetches the authoritative record, the cache miss can amplify pressure on the database. A bounded single flight approach lets one eligible request refresh a key while others wait or receive an explicitly permitted older value.

### sd-29 — The tradeoff is explicit

Planned start 466.7 s · 18.9 s · 51 words (target 50, range 45–55)

Cache metadata when an older value for a short period is acceptable. Keep authorization checks and ownership decisions correct for the current access policy. When a system requires immediately visible changes, a casually stale cache is the wrong solution. The design is a set of promises, not a collection of nouns.

## 07 — Uploads and asynchronous work

### sd-30 — Split the upload operation

Planned start 485.6 s · 16.2 s · 43 words (target 43, range 39–47)

Authenticate the user, assign an identifier, accept the bytes, and then produce the smaller renditions. The client should receive a truthful status. Saying that a picture has been accepted is not the same as saying that every derived image is ready to display.

### sd-31 — Direct upload with limited permission

Planned start 501.8 s · 17.5 s · 47 words (target 47, range 43–51)

Large bytes do not need to pass through the feed application process. After authorization an application may issue a narrowly scoped, time limited upload permission. The client sends its object directly to storage. The server validates the completed upload before it marks the uploaded source as verified.

### sd-32 — A queue creates a buffer

Planned start 519.3 s · 19.3 s · 52 words (target 52, range 47–57)

Thumbnail generation takes work. If the service accepts a burst of uploads, put rendition tasks in a durable queue and let bounded workers process them. The queue decouples the incoming burst from the processing rate. It does not create unlimited capacity and it does not prove that the queued work has finished.

### sd-33 — The backlog is arithmetic

Planned start 538.6 s · 19.3 s · 52 words (target 52, range 47–57)

Assume a burst brings three hundred jobs per second while the workers can finish two hundred. For ten seconds the backlog grows by a hundred each second. At the end, one thousand jobs remain. If the incoming rate stays above processing capacity forever, the queue keeps growing until something imposes a limit.

### sd-34 — Recovery after the burst

Planned start 557.9 s · 19 s · 51 words (target 51, range 46–56)

Now suppose the arrival rate falls to one hundred jobs per second. Workers still finish two hundred whenever work is available. The backlog drains by a hundred each second and reaches zero after ten more seconds. The useful operational signal is often how long the oldest unfinished job has been waiting.

### sd-35 — Duplicate work must be safe

Planned start 576.9 s · 17.9 s · 48 words (target 48, range 44–52)

A worker can finish a rendition and then lose its connection before acknowledging the queue. Depending on the queue contract, the task may be delivered again. Give each logical task a stable identifier and a deterministic output key. Check existing completed state before doing another externally visible operation.

### sd-36 — Bound the retry loop

Planned start 594.8 s · 18.2 s · 49 words (target 49, range 45–53)

If storage is unavailable, retrying every failed task immediately may create another load spike. Use a bounded retry delay, a cap, and jitter when appropriate. Keep permanently failing work visible to operators and avoid retrying errors that will never succeed. These limits protect both the queue and the dependency.

## 08 — Data at scale

### sd-37 — Replicas are not extra write shards

Planned start 613.0 s · 18.3 s · 49 words (target 49, range 45–53)

As read traffic grows, copies of the database can help with eligible read operations. Replication copies data; partitioning divides data. If the primary accepts writes and replicas apply them asynchronously, a read may not see the newest change yet. The application needs to know which reads tolerate that lag.

### sd-38 — Read your own write

Planned start 631.3 s · 17.5 s · 47 words (target 47, range 43–51)

A person changes a caption and immediately refreshes the page. A replica has not received that change yet, so the older caption could appear. For this interaction, choose an appropriate consistency strategy, such as a primary read or a supported session guarantee, since replication is not instant.

### sd-39 — Partition by the access pattern

Planned start 648.8 s · 18.6 s · 50 words (target 50, range 45–55)

If a single data store eventually cannot handle the write workload or dataset, consider partitioning records. A user identifier can be a reasonable key when most reads and writes concern one user's photos. But reading a following feed may touch multiple partitions. Choose a key with those operations in mind.

### sd-40 — Not every partition gets equal traffic

Planned start 667.4 s · 18 s · 48 words (target 48, range 44–52)

Even with many users, a single celebrity can receive a disproportionate share of reads or writes. A partition key that looks balanced by record count may be badly skewed by demand. Measure activity by key and partition. Splitting data alone does not guarantee that the workload is balanced.

### sd-41 — Keep a small system small

Planned start 685.4 s · 16.8 s · 45 words (target 45, range 41–49)

Database distribution creates new responsibilities: routing, moving data, recovery, and cross partition access. Begin with a design you can operate and measure. Introduce partitions when observed constraints justify them, then test how both queries and recovery procedures behave. Enough architecture is better than impressive architecture.

## 09 — Failure is part of the design

### sd-42 — An instance falls over

Planned start 702.2 s · 19 s · 51 words (target 51, range 46–56)

Suppose one application instance stops responding during a busy period. A health mechanism can mark it ineligible for new traffic. The load balancer sends new work only to eligible instances. Existing work may still fail, and the remaining servers need enough capacity to avoid turning one failure into a wider breakdown.

### sd-43 — The timeout boundary

Planned start 721.2 s · 14.7 s · 39 words (target 39, range 36–42)

When a remote call has taken too long, the caller needs a deadline so resources are not held indefinitely. But abandoning a request does not necessarily stop the work remotely. Treat the outcome as unknown and design recovery accordingly.

### sd-44 — Retry only with a contract

Planned start 735.9 s · 18.3 s · 49 words (target 49, range 45–53)

A repeated upload request should not create multiple posts because a response was lost. Keep a request identifier tied to a logical operation and check that repeated requests agree with the original input. The system can then return the recorded result when it has already completed the same operation.

### sd-45 — A queue cannot hide infinite overload

Planned start 754.2 s · 17.2 s · 46 words (target 46, range 42–50)

If the image processing queue grows too large, adopt an admission policy. Limit new work, reserve critical capacity, and return a clear temporary failure when needed. A system that says no early can protect the requests already accepted. A silent wait forever is not good availability.

### sd-46 — What restores data?

Planned start 771.4 s · 16.5 s · 44 words (target 44, range 40–48)

Recovery means more than restarting processes. Imagine a database mistake deletes many records. A replica may faithfully copy the mistake. A tested backup and restore plan addresses a different failure mode. Set recovery time and recovery point targets, test an isolated restore against them.

## 10 — Prove the final design

### sd-47 — Measure what people experience

Planned start 787.9 s · 17.9 s · 48 words (target 48, range 44–52)

The infrastructure dashboards can be green while pictures fail to display. Monitor completed user tasks, not just machine health. Measure the percentage of usable feed responses, the time until a picture is visible, the age of queued jobs, and the fraction of processed uploads that truly become ready.

### sd-48 — The entire latency distribution

Planned start 805.8 s · 19.3 s · 52 words (target 52, range 47–57)

An average hides the people who wait longest. If most feed requests complete quickly and a small set take seconds, the mean can look reasonable despite a bad experience. Track a high percentile and investigate the slow requests. Diagnose whether that time was network transfer, database execution, or waiting for a worker.

### sd-49 — Replay the read path

Planned start 825.1 s · 22.8 s · 62 words (target 61, range 55–67)

We can now replay the viral photograph. The browser requests the feed through the application gateway, receives authorized metadata, then requests the picture using the separate media path. A cache that has an eligible copy can serve the bytes. A missed copy goes to origin, where capacity and access controls still matter. The edge then returns the authorized picture to the browser.

### sd-50 — Replay the upload path

Planned start 847.9 s · 18.6 s · 50 words (target 50, range 45–55)

The other journey starts with an authorized upload. The original is verified, a durable task is recorded, a worker produces the smaller renditions, and the metadata eventually becomes ready. Keeping the status explicit makes failure recoverable and lets the application tell the truth about work that is still in progress.

### sd-51 — Design an experiment

Planned start 866.5 s · 14.4 s · 38 words (target 38, range 35–41)

Test a representative mixture of feeds and uploads. Increase the load, remove an application instance, simulate a slow storage response, and then recover. Verify what users received, which jobs finished, whether duplicates appeared, and whether the system recovered.

### sd-52 — The fundamental design principle

Planned start 880.9 s · 19.1 s · 52 words (target 52, range 47–57)

The application did not become scalable because we drew more boxes. It became easier to reason about because we separated responsibilities, calculated demand, bounded waiting, and specified what success means at each boundary. Start with the smallest system that satisfies those promises. Let measured evidence, not fashion, determine what you add next.
