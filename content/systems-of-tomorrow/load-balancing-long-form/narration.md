# Load Balancing Explained: Why One Server Is Still Overloaded

Systems of Tomorrow · English · 1920 × 1080 · 30 fps · 600 s planned · Kokoro af_sarah at 1×. All timings await measured narration.

## Two fans, two outcomes

### lb-01 — The spinner

Planned start 0.0 s · 16.9 s · 44 words (target 45, range 41–49)

Two fans click Buy at the same instant. Maya gets a ticket. Leo watches a spinner. On the operations screen, three servers have each received exactly ten requests. The load balancer looks like it's doing a perfect job. So why is Leo still waiting?

### lb-02 — One way in

Planned start 16.9 s · 20.1 s · 53 words (target 54, range 49–59)

The ticket site has one public address in our example. Behind it sit three copies of the checkout application. A load balancer receives incoming requests and chooses a destination for each one. The browser can keep talking to the same address even when different servers handle consecutive requests. Watch these first three arrivals.

### lb-03 — Round robin

Planned start 37.0 s · 17.3 s · 45 words (target 46, range 42–50)

The first request goes to server one, the second to server two, and the third to server three. Then the cycle repeats. That's round robin. With equal weights and all three servers available, thirty requests divide neatly into ten apiece. What did each request cost?

### lb-04 — The expensive seat hold

Planned start 54.3 s · 16.6 s · 43 words (target 44, range 40–48)

Imagine a seat lookup occupies a worker for ten milliseconds. A seat hold that waits on a locked record occupies that worker for nine hundred and ten milliseconds. Assume one worker per server, handling one request at a time. These are illustrative numbers.

### lb-05 — Same count, ten times the work

Planned start 70.9 s · 20.1 s · 53 words (target 54, range 49–59)

Servers one and three each get ten lookups. That's a hundred milliseconds of work per server. Server two gets nine lookups and that single slow hold. Ninety milliseconds plus nine hundred and ten makes a full second. The three request counters were identical. The middle worker was occupied for ten times as long.

### lb-06 — Leo joins the queue

Planned start 91.0 s · 20.1 s · 53 words (target 54, range 49–59)

Now put the slow hold first on server two. Leo's quick lookup lands just behind it. His request needs only ten milliseconds once it starts, but it has to wait for the worker. Maya's lookup lands on an idle server. The delay Leo experiences is mostly time his request spends doing absolutely nothing.

## What can the balancer see?

### lb-07 — Connections or requests?

Planned start 111.1 s · 20.1 s · 53 words (target 54, range 49–59)

Could the balancer have sent Leo somewhere else? That depends on what it can see. A typical layer four balancer picks a destination for a new transport connection. Once that connection reaches server two, later messages on the same connection normally follow it. There may be no new routing decision when Leo clicks.

### lb-08 — One connection, many streams

Planned start 131.2 s · 13.7 s · 35 words (target 36, range 33–39)

Consider HTTP two. One connection can carry several overlapping streams. Picture a browser loading a seating map, checking prices and fetching availability together. A connection counter can show one while three requests are in progress.

### lb-09 — Routing by path

Planned start 144.9 s · 20.5 s · 54 words (target 55, range 50–60)

A layer seven proxy that terminates the encrypted connection can read the web requests inside it. Now the path is visible. The proxy could send seat maps to a pool built for browsing and reservations to a separate checkout pool. If heavy browsing caused the queue, that separation could protect people trying to pay.

## Three ways to choose a server

### lb-10 — Weighted round robin

Planned start 165.4 s · 20.8 s · 55 words (target 56, range 51–61)

Let's keep one checkout pool and change the rule instead. Suppose a load test shows server one can handle twice the traffic of either neighbor. Give it twice the weight. Across forty comparable requests, we'd aim for twenty, ten and ten. This works beautifully for a predictable difference in capacity. A sudden lock is different.

### lb-11 — Least connections

Planned start 186.2 s · 18 s · 47 words (target 48, range 44–52)

Try least connections. Right now, server one has four active connections, server two has one, and server three has three. With equal weights, which one wins? Server two. If its single connection carries a dozen busy streams, the smallest number could point straight at the busiest machine.

### lb-12 — Least outstanding requests

Planned start 204.2 s · 18.4 s · 48 words (target 49, range 45–53)

A request aware proxy can use another signal. Count requests sent to each target that haven't finished yet. Now the numbers might be four, twelve and three. The next request goes to server three. As a slow server accumulates unfinished work, it tends to receive fewer new assignments.

### lb-13 — The invisible wait

Planned start 222.6 s · 20.8 s · 55 words (target 56, range 51–61)

Go back to the instant just after the lock begins. Server two has one unfinished request. Server three has two quick lookups. Least outstanding requests would favor server two, even though server three could finish both lookups before the lock clears. The balancer knows how many jobs are open. It doesn't know when they'll finish.

## Where does the basket live?

### lb-14 — An empty basket

Planned start 243.4 s · 16.6 s · 43 words (target 44, range 40–48)

There's another reason Leo might need a particular server. Suppose he puts two tickets in his basket and server two keeps the basket only in memory. His next request reaches server three. It has no record of his selection. His basket looks empty.

### lb-15 — Sticky sessions

Planned start 260.0 s · 20.1 s · 53 words (target 54, range 49–59)

One workaround is a sticky session. A cookie lets the balancer recognize Leo and favor the same target while it's eligible. His basket reappears. But a group of busy returning shoppers can keep hitting an already crowded server. And if that process disappears, the cookie can't bring back the contents of its memory.

### lb-16 — Shared state

Planned start 280.1 s · 19.8 s · 52 words (target 53, range 48–58)

Instead, save the basket in a shared store and give Leo a secure session identifier. Any authorized checkout server can retrieve the basket using that identifier. Routing becomes more flexible. We've also added a dependency. If the store slows down, every checkout server can end up waiting at the very same door.

## When a healthy server is slow

### lb-17 — Green checks, slow sales

Planned start 299.9 s · 17.2 s · 45 words (target 46, range 42–50)

Back at the sale, the dashboard still shows three green checks. Every few seconds the balancer asks each server for a tiny status page. Server two answers immediately because that page never touches the locked record. A successful check tells us exactly what we tested.

### lb-18 — Find the outlier

Planned start 317.1 s · 18.4 s · 48 words (target 49, range 45–53)

Split the checkout measurements by server and by operation. Look at the time before a worker starts, the time inside the handler, and the number of completed reservations. Inspect isolated queues locally. If all three slow down together, check the database before replacing a whole fleet of servers.

### lb-19 — A slow tail

Planned start 335.5 s · 20.4 s · 54 words (target 54, range 49–59)

Here's why a single average can fool you. Imagine a hundred requests. Ninety finish in twenty milliseconds each. Ten take a full second each. The average is just a hundred and eighteen milliseconds, a time nobody actually experienced. Sort those requests from fastest to slowest. The one in position ninety five took a second.

### lb-20 — Draining a target

Planned start 355.9 s · 20.2 s · 53 words (target 54, range 49–59)

Suppose we confirm that server two has a local problem. We can drain it. Stop assigning new requests there and give existing work a bounded window to finish. Watch where the next two arrivals go. One and three take them. Draining helps during deployments too, but a deadline can still interrupt unfinished work.

## Can two servers carry the sale?

### lb-21 — The missing capacity

Planned start 376.1 s · 19.4 s · 51 words (target 52, range 47–57)

Before we do that, run the numbers. Imagine each healthy server can sustain a hundred similar requests per second. Demand is two hundred and forty per second. Split three ways, that's eighty each. Remove one server and the remaining pair would each have to handle a hundred and twenty. Can they?

### lb-22 — Forty more every second

Planned start 395.5 s · 19.4 s · 51 words (target 52, range 47–57)

Together they can finish two hundred requests per second. Forty more arrive every second than they can complete. With an unlimited queue and no cancellations, that's four hundred waiting after ten seconds, starting from empty. Changing the routing algorithm can't close this gap. We need more capacity or less admitted work.

### lb-23 — A waiting room

Planned start 414.9 s · 20.5 s · 54 words (target 55, range 50–60)

For a planned ticket release, we could warm up extra servers before opening the doors. We could also put a waiting room in front of checkout. Admit shoppers at a rate the entire purchase path can sustain. Give the rest a clear place to wait, without making every browser repeatedly start another expensive reservation.

### lb-24 — The retry wave

Planned start 435.4 s · 20.1 s · 53 words (target 54, range 49–59)

Now imagine a thousand browsers time out together. Each immediately tries again. Some original requests are still running, so the extra attempts compete with the very work the customers are waiting for. Give retries a limit. Increase the delay between attempts and add a little randomness so those browsers don't all return together.

## One purchase, one seat

### lb-25 — Did the order go through?

Planned start 455.5 s · 20.5 s · 54 words (target 55, range 50–60)

Leo finally gets to checkout. He presses Pay. The server records his order, but the reply gets lost. From his phone, that looks exactly like a request that never reached the site. If another server handles the retry, how can it tell whether Leo wants a second purchase or an answer about the first?

### lb-26 — One purchase identifier

Planned start 476.0 s · 21.9 s · 58 words (target 59, range 54–64)

Give that purchase attempt a unique key before sending it. Reuse the key on a retry. The service can store the key and the order together in one transaction. When the same customer repeats the same request, another server can return the saved result. Engineers call this an idempotency key. A genuinely new purchase needs a fresh key.

### lb-27 — Two different buyers

Planned start 497.9 s · 21.1 s · 56 words (target 56, range 51–61)

But Maya and Leo could both choose the same last seat. They have different keys. Now we need a separate rule. For this simple design, keep one table of confirmed seats with a unique combination of show and seat number. Two competing inserts for the same spot cannot both commit. Routing alone could never promise that.

### lb-28 — The payment boundary

Planned start 519.0 s · 21.2 s · 56 words (target 57, range 52–62)

What about the charge? A database constraint can't undo a payment made somewhere else. For example, reserve the seat for a limited time, use a stable identifier with a payment provider that supports it, then confirm the booking. If the payment outcome is uncertain, reconcile it before charging again. Expired holds need a recovery plan too.

## Back to Leo

### lb-29 — Replay the sale

Planned start 540.2 s · 19.1 s · 50 words (target 51, range 46–56)

Let's replay the opening with one change. We trace the slow hold and find another worker keeping a database lock while it waits for an outside call. We shorten the transaction, recording a temporary reservation first. The outside call happens after the lock is released. Leo's lookup can start sooner.

### lb-30 — What to measure

Planned start 559.3 s · 20.1 s · 53 words (target 54, range 49–59)

If you're running this sale, what would convince you the fix worked? Replay the same mix of lookups and holds. Compare queue times and slow checkout requests on each server. Then take one server out under controlled conditions. Count completed bookings, check for duplicates, and see how many shoppers have to wait outside.

### lb-31 — The useful question

Planned start 579.4 s · 20.6 s · 55 words (target 56, range 51–61)

Maya and Leo never cared whether each server got ten requests. They wanted a clear answer about their tickets. A load balancer chooses where work goes. The queue tells you whether it can start. The booking record tells you whether it finished. Next time you see three equal bars, ask what those bars are counting.
