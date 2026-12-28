# CAP Theorem Explained: How Two People Bought the Same Seat

Original narration. Planned 639 seconds; measured timing pending.

## The last seat

### cap-01 — Two tickets, one seat

Maya has a ticket for the front row. Row A, seat seven. The usher waves her through. A minute later, Leo shows him a ticket for exactly the same seat. Both have a confirmation email. Both bought directly from the theater. Which one would you let in?

### cap-02 — Rewind to checkout

Rewind to the morning of the sale. Maya taps the last blue square on the seating chart. Her phone sends her request to the western office. On a normal day, the two offices exchange updates. A sale in the west turns that square gray in the east.

### cap-03 — The rule at the door

Here is the rule we need the software to enforce. A seat can have at most one owner for this performance. If two people ask for it, the second customer can get a perfectly good answer. Sorry, that seat is taken. Remember that answer. It matters when we get to availability.

### cap-04 — A race in one office

Before we blame the network, try this inside a single office. Two clerks check the same screen. They both see a free seat. Then each writes a name and hands out a ticket. Even if the last name wins on screen, two people are walking toward the theater.

### cap-05 — One indivisible decision

Give the clerks a single operation instead. Claim the seat only if it is still free. The database checks that condition and changes the owner as one indivisible step. If Maya gets there first, the condition fails for Leo. The clerk issues a ticket only after a successful commit.

## The broken link

### cap-06 — A different failure

Now give each office its own writable copy of the seating chart. Each office uses that careful conditional operation. Suddenly the link goes down. Both buildings have power. Customers can reach their local office. The only thing missing is the ability of the offices to talk to each other.

### cap-07 — The missing message

Maya books the seat in the west. Her local database commits the reservation. She receives her confirmation and closes the app. No message about the booking gets through. East still sees an empty square, exactly as it did before Maya even opened her phone.

### cap-08 — What can East know?

Leo walks into the eastern office and asks whether the seat is free. Imagine two versions of the morning. In one, Maya bought it. In the other, Maya changed her mind. Cover up the western screen. What evidence could the eastern clerk use to tell those stories apart?

### cap-09 — Make your call

If you say the seat is free, you are wrong in the morning where Maya bought it. If you say it is sold, you are wrong in the other morning. Flipping a coin might help you guess. It cannot give Leo a guarantee.

### cap-10 — The third answer

You could wait for a reply. In a real outage, the connection might recover before Leo finishes his coffee. But the silence could last indefinitely. If your answer depends on hearing from the other office, you can no longer promise that every customer will eventually get an answer.

## What CAP actually says

### cap-11 — Three letters, one decision

You just worked through the heart of the CAP theorem. The broken link is a network partition. The two promises in conflict concern what a successful read must tell you, and whether a working office must eventually answer. CAP stands for consistency, availability and partition tolerance. Let’s give each promise its precise meaning.

### cap-12 — A single shared history

Consistency here means linearizability. Picture one shared seating chart, with every operation taking effect at a single instant between its start and finish. Maya finishes booking before Leo starts asking. With no cancellation in between, his read must show the sale. Their requests never overlapped.

### cap-13 — A valid refusal

Availability has a surprisingly specific meaning. Every request reaching a working node must eventually get a valid result. Already taken can be a valid result for a booking attempt. I cannot reach the other office is a service failure. Sending that error back quickly does not turn it into a booking decision.

### cap-14 — The misleading triangle

You may have heard that you just pick two letters. When communication is healthy, both offices can coordinate and answer. The hard choice comes during a partition. Which operations will you let continue in isolation, and which promises are important enough to make someone wait? A CP design preserves consistency through the partition at the cost of availability. An AP design keeps answering but may sacrifice that strong consistency guarantee.

### cap-15 — The design challenge

If the ticket counter made CAP click, like this video and subscribe to Systems of Tomorrow. Now take a look at the concert poster beside the counter. Would you really close the entire theater website because one office cannot confirm a seat? Here is how to keep most of it running.

## Designing around the failure

### cap-16 — One place to sell

Start with a simple design. Only the western office can finalize sales for this performance. Leo asks East to buy a ticket. East needs permission from West. While the link is broken, East can take his contact details, but it cannot honestly give him a confirmed seat.

### cap-17 — Three voting copies

A single office can fail, so consider a different design with three voting copies. A consensus protocol orders the bookings. If two can still communicate, they form a majority and can elect a leader. The isolated copy cannot commit a competing sale on its own.

### cap-18 — What a majority buys

Look at two possible majorities. West and Central agree on the first booking. Later, Central and East might form the next majority. Central belongs to both. That overlap gives a correctly designed protocol a way to preserve committed history across a leadership change. Counting votes alone would not be enough.

### cap-19 — The cost of safety

From the company dashboard, the booking service might look healthy. Maya can still buy tickets on the majority side. Yet Leo cannot complete a booking through his isolated office. That single working office without a valid result is enough to break the theorem’s availability guarantee for this operation.

### cap-20 — Keep browsing open

Meanwhile, Leo opens the event page. The site asks its local cache for the concert poster and returns yesterday’s copy. Suppose all that changed was a photograph of the band. Showing the older picture is a reasonable trade if it lets people keep browsing while the connection recovers.

### cap-21 — A promise on a button

A seating chart needs more care. You can show the last known seating chart with a warning. When Leo requests a reservation, the button changes to checking. If the office cannot verify ownership, offer a waitlist. A place on that list must never look like a confirmed ticket.

## Recovery and the interview

### cap-22 — Two real confirmations

Return to the opening scene. In that version, both offices sold the seat independently. Suppose the records converge after the network recovers and a conflict rule keeps Maya’s booking. Look at Leo’s phone. His email is still there. A database can forget a conflicting value. A customer remembers a promise.

### cap-23 — Repair the human cost

A recovery process flags the conflict and preserves both receipts for review. A staff member contacts Leo and offers a different seat or a refund. That is a business decision. No algorithm can manufacture another front row seat in the same spot. Could we have prevented the conflict without a live connection?

### cap-24 — Divide the rights

Before the doors open, give the west the exclusive right to sell seat seven. Give the east the exclusive right to sell seat eight. Both offices can sell their own inventory during an outage. Neither may borrow a seat from the other side until that right can be transferred safely.

### cap-25 — The empty seat paradox

Now West still has a free seat, but East has sold its allocation. The clerk may have to turn Leo away even though the theater has room. Did we beat the theorem? We changed the question. East can answer whether it has local inventory. It cannot guarantee what is available everywhere.

### cap-26 — An interview answer

In a system design interview, start with the operation. For a confirmed reservation, I need one owner per seat. Then explain what happens during failure. Only the side with authority can confirm. Elsewhere I can show a cached listing and collect a request. Now the interviewer has a design to challenge.

### cap-27 — Back at the door

Run that morning again. Maya shows her ticket for seat seven. Leo shows a message saying he is on the waiting list. He may be disappointed, but he knew that before he left home. The most important word in this entire architecture was the one we chose to put on his screen. Confirmed.
