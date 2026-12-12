# Source plugins

One package per data source, named `plugins/source-<platform>` (for a vendor
platform such as BoardDocs) or `plugins/source-<jurisdiction>` (for a custom
site). Each implements the interface from `packages/source-sdk`; see its
[README](../packages/source-sdk/README.md) for how to write one and test it
against saved fixtures, and [PLAN.md](../PLAN.md#source-plugins) for why.

Start from [`source-example`](source-example).
