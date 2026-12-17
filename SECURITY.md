# Security

Please do not report a vulnerability in a public issue or pull request.

Email [hello@ohnpay.com](mailto:hello@ohnpay.com) with "Security" in the subject, and include:

- the package and version, or `js.ohnpay.com`
- what an attacker could do
- the steps to reproduce it, in Sandbox where possible

Never send a secret key, a webhook secret, a token or a customer's details. If a key has leaked, replace it in the [Merchant portal](https://dashboard.ohnpay.com) first.

Fixes go into the newest version only. `js.ohnpay.com/v1/ohnpay.js` is updated for every store at once; the npm packages need an update on your side.
