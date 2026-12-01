# Archived database seeding

The original database seed implementations were removed from the production backend after the catalog, seller offers, customers, and game keys were populated.

The live application no longer starts in a seed mode. Runtime schema migrations remain in the main backend package for `game_offers` and `game_reviews`, while normal customer, catalog, offer, order, and review functionality continues to use the connected PostgreSQL database.

Keep this directory as project history only. Do not copy archived seed logic back into the production startup path.
