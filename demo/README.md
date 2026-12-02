# Relay browser showcase

From the project root, install the application dependencies, run `npm --prefix demo install`, then `npm --prefix demo run build`. Serve `demo/dist` with any static host.

The showcase imports the application's inbox component and stylesheet. Its local API adapter saves sample conversations and files in localStorage. Workspace navigation opens read-only sample panels. Receive sample chat creates a new incoming message. The sample draft is editable and sending creates a local reply and audit entry. Reset restores the fixtures. Real account access, email, queues, model calls and Stripe require the main application.
