# SQL vs. NoSQL: Which Data Model Fits Your Application?

Michael / en-us / 1.0×. Planned 60 seconds; 141 approximate spoken words; actual duration from media preparation.

## sql-vs-nosql-01 — 11.5 s (27 words)

Your shop needs to open a customer profile with their orders. A relational database and a document database can return the same information using different data models.

## sql-vs-nosql-02 — 12.0 s (28 words)

In a relational design, customers and orders can live in separate tables. An order stores the customer's identifier, and a foreign key can enforce that the customer exists.

## sql-vs-nosql-03 — 11.5 s (27 words)

A query can join those tables by matching the identifier. The database returns the related orders without requiring the application to store them inside every customer record.

## sql-vs-nosql-04 — 11.5 s (27 words)

A document design can embed the orders inside the customer document instead. One document read can retrieve them together, but duplication or growing arrays can become costly.

## sql-vs-nosql-05 — 13.5 s (32 words)

Choose around access patterns, relationships and update rules, not a universal speed ranking. Relational databases and document databases both have tradeoffs. For a shop with frequent order updates, which would you choose?
