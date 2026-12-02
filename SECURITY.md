# Security

Please report vulnerabilities privately to **founding.team@leverra.app**. Do not open a public issue.

Include what you found, how to reproduce it and what it affects. We will reply within a few days.

In scope: a signature or hash that differs from what the exchange expects, an action sent somewhere other than api.hyperliquid.xyz / api.hyperliquid-testnet.xyz, or anything that could leak a key.

The library never stores, logs or sends private keys. It only talks to the Hyperliquid API URLs in `API`. Agent keys can trade but cannot withdraw; keep them out of source control anyway.
