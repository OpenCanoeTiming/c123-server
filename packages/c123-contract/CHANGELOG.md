# Changelog

## [0.6.1](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.6.0...c123-contract-v0.6.1) (2026-12-24)


### Bug Fixes

* **contract:** root depends on the contract workspace by * ([#230](https://github.com/OpenCanoeTiming/c123-server/issues/230)) ([#573](https://github.com/OpenCanoeTiming/c123-server/issues/573)) ([a6cae8a](https://github.com/OpenCanoeTiming/c123-server/commit/a6cae8aaac34f6cb1ea078ab66dbd9c3439b58a2))
* **onsite:** tcp.state not-configured for a process with no TCP source ([#593](https://github.com/OpenCanoeTiming/c123-server/issues/593)) ([5a4e5d1](https://github.com/OpenCanoeTiming/c123-server/commit/5a4e5d1641931fe4a64dd6796456b8e60329753a))

## [0.6.0](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.5.0...c123-contract-v0.6.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* **contract:** ErrorCode gains payload-too-large and internal-error, so an exhaustive Record<ErrorCode, ...> no longer compiles; a body larger than the server reads is 413 payload-too-large, no longer 400 validation-failed.

### Features

* **contract:** one error envelope for errors no route answers; codes for a body too large and an internal failure ([#545](https://github.com/OpenCanoeTiming/c123-server/issues/545)) ([ba3926a](https://github.com/OpenCanoeTiming/c123-server/commit/ba3926a3973d579a42577b8f10ea725eb77dfe88)), refs [#537](https://github.com/OpenCanoeTiming/c123-server/issues/537)

## [0.5.0](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.4.0...c123-contract-v0.5.0) (2026-12-07)


### Features

* **contract:** a penalty write with value null clears the gate ([#524](https://github.com/OpenCanoeTiming/c123-server/issues/524)) ([2a28c3e](https://github.com/OpenCanoeTiming/c123-server/commit/2a28c3e7bb72869da2a7852862362240058a1d86))

## [0.4.0](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.3.0...c123-contract-v0.4.0) (2026-12-07)


### ⚠ BREAKING CHANGES

* **contract:** events on live: creating them, keys, name, details, image and state; a Course's layout ([#519](https://github.com/OpenCanoeTiming/c123-server/issues/519))

### Features

* **contract:** events on live: creating them, keys, name, details, image and state; a Course's layout ([#519](https://github.com/OpenCanoeTiming/c123-server/issues/519)) ([3e350ab](https://github.com/OpenCanoeTiming/c123-server/commit/3e350abcfed439b814a64b15e0907569bd1a8e13))

## [0.3.0](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.2.0...c123-contract-v0.3.0) (2026-12-03)


### Features

* **contract:** ship the tier-1 conformance vectors ([#498](https://github.com/OpenCanoeTiming/c123-server/issues/498)) ([8827e62](https://github.com/OpenCanoeTiming/c123-server/commit/8827e6227ea0f734a387d509dfc78270acf7e8ad))

## [0.2.0](https://github.com/OpenCanoeTiming/c123-server/compare/c123-contract-v0.1.0...c123-contract-v0.2.0) (2026-11-23)


### Features

* **contract:** document registry install and shipped schemas in the README ([#438](https://github.com/OpenCanoeTiming/c123-server/issues/438)) ([f2e3272](https://github.com/OpenCanoeTiming/c123-server/commit/f2e3272adfc568afab044139098d1786e9a85514))

## 0.1.0 (2026-11-05)


### Features

* **contract:** add the @opencanoetiming/c123-contract package ([#226](https://github.com/OpenCanoeTiming/c123-server/issues/226)) ([95b15fa](https://github.com/OpenCanoeTiming/c123-server/commit/95b15fa244798a6c38f43c90c601bec38a93f0de))
