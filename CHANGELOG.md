# Changelog

## [2.0.0](https://github.com/OpenCanoeTiming/c123-server/compare/v0.12.2...v2.0.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* Version 2.x needs c123-scoreboard 4.x and penalty-check 2.x; older boards and tablets do not work with it. Settings, board configurations, images, penalty checks and flags of 0.12.x are not taken over; enter the settings again on the admin page. Live results need c123-live-mini 1.x, and server 0.12.x cannot send to it. The way back is the installer of release v0.12.2; keep it before the upgrade. For developers, the legacy REST routes, the old message set on /ws, the custom-parameter definitions, the update check and the library entry are gone. See docs/DEPLOYMENT.md.

### Features

* **admin-ui:** admin UI for the on-site process ([#331](https://github.com/OpenCanoeTiming/c123-server/issues/331)) ([#429](https://github.com/OpenCanoeTiming/c123-server/issues/429)) ([4eae7b8](https://github.com/OpenCanoeTiming/c123-server/commit/4eae7b8975db0f36fb1957d18bbf2eb6571c005d))
* **admin-ui:** adopt timing-design-system 1.2 and drop the parallel stylesheet ([#221](https://github.com/OpenCanoeTiming/c123-server/issues/221)) ([#341](https://github.com/OpenCanoeTiming/c123-server/issues/341)) ([2bbe243](https://github.com/OpenCanoeTiming/c123-server/commit/2bbe243e4dc5c7509e76089de010eabc0da34da5))
* **admin-ui:** default assets section ([#455](https://github.com/OpenCanoeTiming/c123-server/issues/455)) ([#475](https://github.com/OpenCanoeTiming/c123-server/issues/475)) ([e939805](https://github.com/OpenCanoeTiming/c123-server/commit/e9398052480017be2b5e6fbc45dd8f3f629c7e81))
* **admin-ui:** per-client asset overrides in the client dialog ([#476](https://github.com/OpenCanoeTiming/c123-server/issues/476)) ([19d9c66](https://github.com/OpenCanoeTiming/c123-server/commit/19d9c662e682f43a42058a926679676076f17591))
* **admin-ui:** the live panel ([#497](https://github.com/OpenCanoeTiming/c123-server/issues/497)) ([#510](https://github.com/OpenCanoeTiming/c123-server/issues/510)) ([31aa441](https://github.com/OpenCanoeTiming/c123-server/commit/31aa4410f2e6bfa438c29ca5d4f32344f574dc19))
* **admin-ui:** XML source block in the Sources card ([#458](https://github.com/OpenCanoeTiming/c123-server/issues/458)) ([#479](https://github.com/OpenCanoeTiming/c123-server/issues/479)) ([2b3a24f](https://github.com/OpenCanoeTiming/c123-server/commit/2b3a24fe8eab9613927a4e4aa207c2e2aa2f61bc))
* **admin:** tell the operator when the server does not answer ([#632](https://github.com/OpenCanoeTiming/c123-server/issues/632)) ([2faafc3](https://github.com/OpenCanoeTiming/c123-server/commit/2faafc33055a5756db2e36c23d0635a8c6206e31))
* **bridge:** deliver push descriptors to live with coalescing, backoff and re-push ([#493](https://github.com/OpenCanoeTiming/c123-server/issues/493)) ([#503](https://github.com/OpenCanoeTiming/c123-server/issues/503)) ([3a98298](https://github.com/OpenCanoeTiming/c123-server/commit/3a9829842299bb3e8a3b1a7dd6df95a8a6441c25))
* **bridge:** live configuration per event, start-up wiring and SourceStatus.live ([#494](https://github.com/OpenCanoeTiming/c123-server/issues/494)) ([#504](https://github.com/OpenCanoeTiming/c123-server/issues/504)) ([c0e086b](https://github.com/OpenCanoeTiming/c123-server/commit/c0e086b66d7de5327b42648b5b12a915a9e293f2))
* **bridge:** map on-site units to live push descriptors ([#492](https://github.com/OpenCanoeTiming/c123-server/issues/492)) ([#500](https://github.com/OpenCanoeTiming/c123-server/issues/500)) ([9105f44](https://github.com/OpenCanoeTiming/c123-server/commit/9105f4463779e7e330a803a5c4266d7d1d340c26))
* **bridge:** push a Course's layout, slots and captions while known ([#523](https://github.com/OpenCanoeTiming/c123-server/issues/523)) ([32c17aa](https://github.com/OpenCanoeTiming/c123-server/commit/32c17aa63da50b7ce1e0dd11c4315e9f2603f2b6))
* **contract:** a penalty write with value null clears the gate ([#524](https://github.com/OpenCanoeTiming/c123-server/issues/524)) ([2a28c3e](https://github.com/OpenCanoeTiming/c123-server/commit/2a28c3e7bb72869da2a7852862362240058a1d86))
* **contract:** add the @opencanoetiming/c123-contract package ([#226](https://github.com/OpenCanoeTiming/c123-server/issues/226)) ([95b15fa](https://github.com/OpenCanoeTiming/c123-server/commit/95b15fa244798a6c38f43c90c601bec38a93f0de))
* **contract:** events on live, with creating them, keys, name, details, image and state, and a Course's layout ([#495](https://github.com/OpenCanoeTiming/c123-server/issues/495), [#501](https://github.com/OpenCanoeTiming/c123-server/issues/501)) ([3e350ab](https://github.com/OpenCanoeTiming/c123-server/commit/3e350abcfed439b814a64b15e0907569bd1a8e13))
* **contract:** one error envelope for errors no route answers; codes for a body too large and an internal failure ([#537](https://github.com/OpenCanoeTiming/c123-server/issues/537)) ([ba3926a](https://github.com/OpenCanoeTiming/c123-server/commit/ba3926a3973d579a42577b8f10ea725eb77dfe88))
* **core:** an Attempt removed upstream is removed, keyed by the bib; attempt.deleted on /ws ([#365](https://github.com/OpenCanoeTiming/c123-server/issues/365)) ([#370](https://github.com/OpenCanoeTiming/c123-server/issues/370)) ([c5d8417](https://github.com/OpenCanoeTiming/c123-server/commit/c5d8417c2d247438267d9ed886c1092c1591bcb5))
* **core:** leave constant and round 20 rulings ([#264](https://github.com/OpenCanoeTiming/c123-server/issues/264)) ([5984795](https://github.com/OpenCanoeTiming/c123-server/commit/59847955740e5081389f7db5bcca3cb7eb757152))
* **core:** merge core ([#257](https://github.com/OpenCanoeTiming/c123-server/issues/257)) ([22e39fa](https://github.com/OpenCanoeTiming/c123-server/commit/22e39fa67865fdb57665f36e26bed7d384f42cb3))
* **core:** Standing assembly ([#269](https://github.com/OpenCanoeTiming/c123-server/issues/269)) ([dfbec28](https://github.com/OpenCanoeTiming/c123-server/commit/dfbec28ac166d3afaa2d275a8d52c2634565a28e))
* dev-env runs the on-site process ([#418](https://github.com/OpenCanoeTiming/c123-server/issues/418)) ([4df19e4](https://github.com/OpenCanoeTiming/c123-server/commit/4df19e44fec6ed89f88a658b3eb722df0a55eae2))
* **dev-env:** one-command player + server environment ([#219](https://github.com/OpenCanoeTiming/c123-server/issues/219)) ([8f464f0](https://github.com/OpenCanoeTiming/c123-server/commit/8f464f0a2591beb846c8e00ee2fe60d0ba812a7f))
* **gates:** npm run gates, with data-gate tests, whole-recording gate 2 and gate 3, and no skips ([#313](https://github.com/OpenCanoeTiming/c123-server/issues/313)) ([#317](https://github.com/OpenCanoeTiming/c123-server/issues/317)) ([65e1e4f](https://github.com/OpenCanoeTiming/c123-server/commit/65e1e4fe89d60b78deed6c560471208fb5163337))
* **ingest,core,onsite:** a Phase that leaves the schedule is removed ([#382](https://github.com/OpenCanoeTiming/c123-server/issues/382)) ([#390](https://github.com/OpenCanoeTiming/c123-server/issues/390)) ([f3daf63](https://github.com/OpenCanoeTiming/c123-server/commit/f3daf63e0326c46bff97019313a6aa2fe9a2cbe8))
* **ingest:** content age, xml states, classification snapshot per round 18 ([#254](https://github.com/OpenCanoeTiming/c123-server/issues/254)) ([71c22b4](https://github.com/OpenCanoeTiming/c123-server/commit/71c22b4be9b7b120683e3e2b0b744e25a65d7ac0))
* **ingest:** Event.details from the XML Events table; same-id event.changed ([#283](https://github.com/OpenCanoeTiming/c123-server/issues/283)) ([#366](https://github.com/OpenCanoeTiming/c123-server/issues/366)) ([db18f81](https://github.com/OpenCanoeTiming/c123-server/commit/db18f815b950b68759eadfb950e36c4b5f0a2469))
* **ingest:** TCP and XML parsers per DERIVATIONS ([#246](https://github.com/OpenCanoeTiming/c123-server/issues/246)) ([893ec70](https://github.com/OpenCanoeTiming/c123-server/commit/893ec70f08a34419855f20bec19d732e415e7a22))
* **ingest:** XML snapshot reader ([#250](https://github.com/OpenCanoeTiming/c123-server/issues/250)) ([b1897e5](https://github.com/OpenCanoeTiming/c123-server/commit/b1897e5e15e9d682ba96b9c80de036aa6c32f669))
* **installer:** installer for the new line, smoke-tested on windows-latest ([#465](https://github.com/OpenCanoeTiming/c123-server/issues/465)) ([#483](https://github.com/OpenCanoeTiming/c123-server/issues/483)) ([0cd7300](https://github.com/OpenCanoeTiming/c123-server/commit/0cd7300112ed0121ce5b97dd9c569f2cce6c5d21))
* on-site log file and GET /api/logs ([#395](https://github.com/OpenCanoeTiming/c123-server/issues/395)) ([#421](https://github.com/OpenCanoeTiming/c123-server/issues/421)) ([f23adc9](https://github.com/OpenCanoeTiming/c123-server/commit/f23adc989dc8781128da82db4a3b7921bfdcf26e))
* on-site process mints and persists its eventId ([#419](https://github.com/OpenCanoeTiming/c123-server/issues/419)) ([9467da8](https://github.com/OpenCanoeTiming/c123-server/commit/9467da8ef3852f78fce5e31cd335ad33f0a12ec1))
* **onsite:** accept a penalty clear (value null) and send it to Canoe123 ([#526](https://github.com/OpenCanoeTiming/c123-server/issues/526)) ([3b4480c](https://github.com/OpenCanoeTiming/c123-server/commit/3b4480cfc5d85165a0f9f9da9f2eea232e01cd06))
* **onsite:** client configuration on /ws/client and /api/clients ([#328](https://github.com/OpenCanoeTiming/c123-server/issues/328)) ([#422](https://github.com/OpenCanoeTiming/c123-server/issues/422)) ([6b4b757](https://github.com/OpenCanoeTiming/c123-server/commit/6b4b75757c7a03f3f55996622e932ffeba609aae))
* **onsite:** default assets store, routes and ConfigPush ([#454](https://github.com/OpenCanoeTiming/c123-server/issues/454)) ([#474](https://github.com/OpenCanoeTiming/c123-server/issues/474)) ([85e53a8](https://github.com/OpenCanoeTiming/c123-server/commit/85e53a86e5e591bf018d1a3f7bd1695173393967))
* **onsite:** log the previous event when a new event starts ([#533](https://github.com/OpenCanoeTiming/c123-server/issues/533)) ([ac8b81c](https://github.com/OpenCanoeTiming/c123-server/commit/ac8b81cb1e4c0d54b613d73fa8120b744f98103e))
* **onsite:** log torn and abandoned XML reads ([#198](https://github.com/OpenCanoeTiming/c123-server/issues/198)) ([#433](https://github.com/OpenCanoeTiming/c123-server/issues/433)) ([e2ebe51](https://github.com/OpenCanoeTiming/c123-server/commit/e2ebe51b06332db09620d29c740ee2788715ca3b))
* **onsite:** none shows nothing, an unset board image is the default graphic ([#617](https://github.com/OpenCanoeTiming/c123-server/issues/617)) ([94b71f5](https://github.com/OpenCanoeTiming/c123-server/commit/94b71f524a54075d5133f7273523f76a457f1753))
* **onsite:** on-site REST/WS process, contract §7 ([#210](https://github.com/OpenCanoeTiming/c123-server/issues/210)) ([#285](https://github.com/OpenCanoeTiming/c123-server/issues/285)) ([af279f3](https://github.com/OpenCanoeTiming/c123-server/commit/af279f34c1d90d639936f8a6ae79721bc04066e3))
* **onsite:** POST /api/admin/events starts a new event ([#331](https://github.com/OpenCanoeTiming/c123-server/issues/331)) ([#428](https://github.com/OpenCanoeTiming/c123-server/issues/428)) ([9a4d2ad](https://github.com/OpenCanoeTiming/c123-server/commit/9a4d2ad6a26bb64ec73ec18fdafd85be087e5207))
* **onsite:** rename the current event from the admin page ([#459](https://github.com/OpenCanoeTiming/c123-server/issues/459)) ([#480](https://github.com/OpenCanoeTiming/c123-server/issues/480)) ([787c50c](https://github.com/OpenCanoeTiming/c123-server/commit/787c50c461a34a2ad6d7a8721edc8ef37b0b926c))
* **onsite:** write path, penalty writes and checks with durable keys and one echo rule in every lifetime ([#212](https://github.com/OpenCanoeTiming/c123-server/issues/212)) ([#299](https://github.com/OpenCanoeTiming/c123-server/issues/299)) ([2e31f92](https://github.com/OpenCanoeTiming/c123-server/commit/2e31f9201c05f63b7c84ff4536e1ba67d632b5b4))
* **onsite:** XML mismatch check, route and banner ([#460](https://github.com/OpenCanoeTiming/c123-server/issues/460)) ([#481](https://github.com/OpenCanoeTiming/c123-server/issues/481)) ([7d6a3ff](https://github.com/OpenCanoeTiming/c123-server/commit/7d6a3ff44a803554777b8f611257639c79a633a4))
* **onsite:** XML source as a saved setting, with routes and auto modes ([#457](https://github.com/OpenCanoeTiming/c123-server/issues/457)) ([#477](https://github.com/OpenCanoeTiming/c123-server/issues/477)) ([3a25ae9](https://github.com/OpenCanoeTiming/c123-server/commit/3a25ae935b02eea68921adcacc95f154c8954ab8))
* showClub and showNation in a client's configuration ([#592](https://github.com/OpenCanoeTiming/c123-server/issues/592)) ([d92ade5](https://github.com/OpenCanoeTiming/c123-server/commit/d92ade5bf1f240c4edd6c3dfc31037829e03f79c))
* **store:** durable gate checks and flags ([#272](https://github.com/OpenCanoeTiming/c123-server/issues/272)) ([0cdd197](https://github.com/OpenCanoeTiming/c123-server/commit/0cdd19785b6a882a37a1a692bf1212f0ec9e1a39))
* **supervisor:** npm start and the bin start the supervisor ([#464](https://github.com/OpenCanoeTiming/c123-server/issues/464)) ([#482](https://github.com/OpenCanoeTiming/c123-server/issues/482)) ([aa6e0ba](https://github.com/OpenCanoeTiming/c123-server/commit/aa6e0ba2db50f42d202fb6224f7b5add4db0eab2))
* **supervisor:** supervise the on-site process with restart, clean stop and one instance ([#473](https://github.com/OpenCanoeTiming/c123-server/issues/473)) ([37b9864](https://github.com/OpenCanoeTiming/c123-server/commit/37b98646f883d92ec4e2576a918b480189c7c2f9))
* **supervisor:** tray and notifications on the supervisor ([#462](https://github.com/OpenCanoeTiming/c123-server/issues/462)) ([#478](https://github.com/OpenCanoeTiming/c123-server/issues/478)) ([2515388](https://github.com/OpenCanoeTiming/c123-server/commit/2515388b9658d8bd88137b53d62d6e8423b7780e))
* the 2.x line replaces the legacy server ([8af037b](https://github.com/OpenCanoeTiming/c123-server/commit/8af037b6952f966bdc1d70537544947e347fcda0))
* **tools:** direct-injection replay and round 24 and 25 core ([#277](https://github.com/OpenCanoeTiming/c123-server/issues/277)) ([6afef9a](https://github.com/OpenCanoeTiming/c123-server/commit/6afef9ae53f8e04358ee0d36afb039e50bd095b6))


### Bug Fixes

* arm the bridge's request timeout on real time ([#605](https://github.com/OpenCanoeTiming/c123-server/issues/605)) ([1eefd47](https://github.com/OpenCanoeTiming/c123-server/commit/1eefd47fceaac40f64a4826035a6523730f56070))
* authenticate npm ci against GitHub Packages via NODE_AUTH_TOKEN ([#448](https://github.com/OpenCanoeTiming/c123-server/issues/448)) ([9e2cfc1](https://github.com/OpenCanoeTiming/c123-server/commit/9e2cfc1be6516ff62cb477f6b07876e17c362a50))
* **bridge:** a whole-Phase replace voids the waiting pushes of its Attempts ([#531](https://github.com/OpenCanoeTiming/c123-server/issues/531)) ([#532](https://github.com/OpenCanoeTiming/c123-server/issues/532)) ([2cbbe11](https://github.com/OpenCanoeTiming/c123-server/commit/2cbbe11ff3ca16329b91e9dfbcf2210bd3185ee9))
* code for the M2 P3a rulings (event name origin, calendar dates, flag 404, push on creation, ingest-only diagnostics) ([#373](https://github.com/OpenCanoeTiming/c123-server/issues/373)) ([#374](https://github.com/OpenCanoeTiming/c123-server/issues/374)) ([a9f1d75](https://github.com/OpenCanoeTiming/c123-server/commit/a9f1d75e3b2aa1c070cf5ee1c23aa11610bf70c1))
* **contract:** root depends on the contract workspace by * ([#230](https://github.com/OpenCanoeTiming/c123-server/issues/230)) ([#573](https://github.com/OpenCanoeTiming/c123-server/issues/573)) ([a6cae8a](https://github.com/OpenCanoeTiming/c123-server/commit/a6cae8aaac34f6cb1ea078ab66dbd9c3439b58a2))
* **core,ingest:** category standing numbering and CatRnk check; asOf, behindSeconds, classification guard; kept decidedIn replaced whole ([#271](https://github.com/OpenCanoeTiming/c123-server/issues/271), [#358](https://github.com/OpenCanoeTiming/c123-server/issues/358)) ([#388](https://github.com/OpenCanoeTiming/c123-server/issues/388)) ([9909c9b](https://github.com/OpenCanoeTiming/c123-server/commit/9909c9bd7b40034ffde7e625fcc01e7b4c2d1943))
* **core,ingest:** format from the parser's statement only; no id read in the core ([#377](https://github.com/OpenCanoeTiming/c123-server/issues/377)) ([#389](https://github.com/OpenCanoeTiming/c123-server/issues/389)) ([046eb6d](https://github.com/OpenCanoeTiming/c123-server/commit/046eb6ddd598fb6f75643a9492ad0e659f2a5849))
* **core,ingest:** no running outcome beside a status other than on-course; a withdrawn finish takes its Completed closure ([#318](https://github.com/OpenCanoeTiming/c123-server/issues/318)) ([#379](https://github.com/OpenCanoeTiming/c123-server/issues/379)) ([b79544b](https://github.com/OpenCanoeTiming/c123-server/commit/b79544bae460cd3102733cc9d9882a752c530211))
* **core,ingest:** pair by classId and format, no RaceId parsed; a first run's sibling is derived by the core ([#287](https://github.com/OpenCanoeTiming/c123-server/issues/287)) ([#376](https://github.com/OpenCanoeTiming/c123-server/issues/376)) ([6d968ab](https://github.com/OpenCanoeTiming/c123-server/commit/6d968ab4c0d130aa54bd7a144e3e075b2407d758))
* **core:** a contradiction leaves no tcp marker on an xml-only field ([#314](https://github.com/OpenCanoeTiming/c123-server/issues/314)) ([#316](https://github.com/OpenCanoeTiming/c123-server/issues/316)) ([ac67e78](https://github.com/OpenCanoeTiming/c123-server/commit/ac67e78295a300740cb54225a23310ba4490d225))
* **core:** a leave withdraws the stream's running outcome behind a table finish or mark ([#312](https://github.com/OpenCanoeTiming/c123-server/issues/312)) ([#315](https://github.com/OpenCanoeTiming/c123-server/issues/315)) ([86ed855](https://github.com/OpenCanoeTiming/c123-server/commit/86ed855d8a0b244d1fbdb908314ce80c86c0c72d))
* **core:** a not-started leave retains nothing; a retraction presents not-started on its own instant ([#386](https://github.com/OpenCanoeTiming/c123-server/issues/386)) ([#387](https://github.com/OpenCanoeTiming/c123-server/issues/387)) ([bdaf118](https://github.com/OpenCanoeTiming/c123-server/commit/bdaf11804a98010c95fb4ce15951e71649d19b54))
* **core:** an absent XML row retracts under the guard; xml-table-emptied; no tcp marker on countingRun ([#321](https://github.com/OpenCanoeTiming/c123-server/issues/321)) ([#369](https://github.com/OpenCanoeTiming/c123-server/issues/369)) ([9e8365e](https://github.com/OpenCanoeTiming/c123-server/commit/9e8365ea28cd2766353525e2313723f0a93cce42))
* **core:** an identical retained-cell re-delivery advances seq, epoch and age ([#295](https://github.com/OpenCanoeTiming/c123-server/issues/295)) ([#353](https://github.com/OpenCanoeTiming/c123-server/issues/353)) ([15a5b6d](https://github.com/OpenCanoeTiming/c123-server/commit/15a5b6d54f10d9dc35066671378a466d5167dbc2))
* **core:** category standings follow every entry's age category, placed or unplaced ([#506](https://github.com/OpenCanoeTiming/c123-server/issues/506)) ([#507](https://github.com/OpenCanoeTiming/c123-server/issues/507)) ([567f5ad](https://github.com/OpenCanoeTiming/c123-server/commit/567f5adb2ed1f0257dae3593adb0cbbed0e6bbeb))
* **core:** decidedIn kept per entry from the last admitted XML row ([#271](https://github.com/OpenCanoeTiming/c123-server/issues/271)) ([#357](https://github.com/OpenCanoeTiming/c123-server/issues/357)) ([5e6b26f](https://github.com/OpenCanoeTiming/c123-server/commit/5e6b26f143eae0aa65babceae9dcff826583b0fb))
* **core:** drop the core option xml 'unreachable'; reshaped vector ([#337](https://github.com/OpenCanoeTiming/c123-server/issues/337)) ([#371](https://github.com/OpenCanoeTiming/c123-server/issues/371)) ([d35fe74](https://github.com/OpenCanoeTiming/c123-server/commit/d35fe7472739b7b57c5d1388143ed6e188c9fb34))
* **core:** phase removal follows item 54 (m) and (n) ([#578](https://github.com/OpenCanoeTiming/c123-server/issues/578)) ([c234d2d](https://github.com/OpenCanoeTiming/c123-server/commit/c234d2d03ae2bdba415901217edf4e930725d926))
* **core:** retained cells take the re-delivery's instant after a binding ([#356](https://github.com/OpenCanoeTiming/c123-server/issues/356), [#354](https://github.com/OpenCanoeTiming/c123-server/issues/354)) ([#380](https://github.com/OpenCanoeTiming/c123-server/issues/380)) ([77cdef8](https://github.com/OpenCanoeTiming/c123-server/commit/77cdef871ee0e37f0a734177800f3a753a3e4386))
* **core:** rounds 26 and 26b ([#281](https://github.com/OpenCanoeTiming/c123-server/issues/281)) ([23b7537](https://github.com/OpenCanoeTiming/c123-server/commit/23b7537127a17b4021775998ca16c24b1d1d4f26))
* **core:** the leave recorded behind a table value; a Cross time-trial leave follows slalom; a contradicted finish takes its closure ([#305](https://github.com/OpenCanoeTiming/c123-server/issues/305)) ([#383](https://github.com/OpenCanoeTiming/c123-server/issues/383)) ([9cbafc4](https://github.com/OpenCanoeTiming/c123-server/commit/9cbafc471cf9e8d7a170cb08aad0e0418bc069c8))
* **dev-env:** --down stops its processes on Windows ([#442](https://github.com/OpenCanoeTiming/c123-server/issues/442)) ([#447](https://github.com/OpenCanoeTiming/c123-server/issues/447)) ([33e2eb2](https://github.com/OpenCanoeTiming/c123-server/commit/33e2eb20b96516ef8503ecc43315fabc24515717))
* **gates:** the 1x gate-2 check allows receive lateness; pin protocol-docs at ec540ad ([#597](https://github.com/OpenCanoeTiming/c123-server/issues/597)) ([2f44b8a](https://github.com/OpenCanoeTiming/c123-server/commit/2f44b8abc4678e27328424c851839185d41604b9))
* **ingest,core:** a * row states no gates; Cross provisional with no course; a refused mark records nothing ([#266](https://github.com/OpenCanoeTiming/c123-server/issues/266)) ([#385](https://github.com/OpenCanoeTiming/c123-server/issues/385)) ([42980d3](https://github.com/OpenCanoeTiming/c123-server/commit/42980d372dbb95384fd1bbc20b7f9be124d8fe9a))
* **ingest:** a classification bib's inner padding collapses to one space ([#335](https://github.com/OpenCanoeTiming/c123-server/issues/335)) ([#364](https://github.com/OpenCanoeTiming/c123-server/issues/364)) ([9b27179](https://github.com/OpenCanoeTiming/c123-server/commit/9b27179349c08ca12f2d7da31b81032befffaa97))
* **installer:** name the installer and its Windows entry after the one version ([#550](https://github.com/OpenCanoeTiming/c123-server/issues/550)) ([#552](https://github.com/OpenCanoeTiming/c123-server/issues/552)) ([f1a83b1](https://github.com/OpenCanoeTiming/c123-server/commit/f1a83b1f77da8dc79c5b7284d754ed1d7a6dccfa))
* **onsite,core:** write path after a failed store write; whole gates vector; several pending writes ([#300](https://github.com/OpenCanoeTiming/c123-server/issues/300), [#345](https://github.com/OpenCanoeTiming/c123-server/issues/345)) ([#378](https://github.com/OpenCanoeTiming/c123-server/issues/378)) ([6986efa](https://github.com/OpenCanoeTiming/c123-server/commit/6986efab5b9f8d1acd6c0d2c1df0a6869e156422))
* **onsite:** a page from another origin calls only the routes of boards and tablets ([#540](https://github.com/OpenCanoeTiming/c123-server/issues/540)) ([#544](https://github.com/OpenCanoeTiming/c123-server/issues/544)) ([bfbc41b](https://github.com/OpenCanoeTiming/c123-server/commit/bfbc41bd3034e1664f3033eed72daddd05221671))
* **onsite:** an invalid store file is set aside and the server starts ([#273](https://github.com/OpenCanoeTiming/c123-server/issues/273)) ([#351](https://github.com/OpenCanoeTiming/c123-server/issues/351)) ([d1b645e](https://github.com/OpenCanoeTiming/c123-server/commit/d1b645e35307e7ec8617cac4a4bb4daed19f8d9c))
* **onsite:** tcp.state not-configured for a process with no TCP source ([#593](https://github.com/OpenCanoeTiming/c123-server/issues/593)) ([5a4e5d1](https://github.com/OpenCanoeTiming/c123-server/commit/5a4e5d1641931fe4a64dd6796456b8e60329753a))
* **server:** 413 payload-too-large for an oversized body; the admin page reads both error shapes ([#546](https://github.com/OpenCanoeTiming/c123-server/issues/546)) ([24c9b54](https://github.com/OpenCanoeTiming/c123-server/commit/24c9b54949b381bc13ce9426833032dd27ac77e0))
* **sources:** preserve UTF-8 characters across TCP chunks ([#541](https://github.com/OpenCanoeTiming/c123-server/issues/541)) ([b8aa21e](https://github.com/OpenCanoeTiming/c123-server/commit/b8aa21e7f2b6a4e5dfef2c96d7500f371c5efcf0))
* supervisor reads child output by line, one log line per task failure, Linux-only tools tests skipped on Windows ([#542](https://github.com/OpenCanoeTiming/c123-server/issues/542)) ([ed65b8f](https://github.com/OpenCanoeTiming/c123-server/commit/ed65b8f205a66c252f312d3ce51beda81f455655))
* **supervisor:** two simultaneous starts leave one instance ([#490](https://github.com/OpenCanoeTiming/c123-server/issues/490)) ([d6d29e8](https://github.com/OpenCanoeTiming/c123-server/commit/d6d29e8609a6eed03c360e6fe9e639716583ec42))
* **test:** kill dev-env up only once both pids are in state.json ([#325](https://github.com/OpenCanoeTiming/c123-server/issues/325)) ([#427](https://github.com/OpenCanoeTiming/c123-server/issues/427)) ([2ba856b](https://github.com/OpenCanoeTiming/c123-server/commit/2ba856bc3aa149548b522023756c7a3982e19123))


### Performance Improvements

* **onsite:** derive check statuses only for the Attempts a unit touched; read pending writes without a copy ([#551](https://github.com/OpenCanoeTiming/c123-server/issues/551)) ([3ef2db0](https://github.com/OpenCanoeTiming/c123-server/commit/3ef2db004d896e5eb61c97763b77ff0e97f41fcf))

## [0.12.2](https://github.com/OpenCanoeTiming/c123-server/compare/v0.12.1...v0.12.2) (2026-10-17)


### Bug Fixes

* **admin:** report the package version instead of a stale constant ([#196](https://github.com/OpenCanoeTiming/c123-server/issues/196)) ([f545eb5](https://github.com/OpenCanoeTiming/c123-server/commit/f545eb586b5b1ed137e5e8a9c96cbde9ed612225)), closes [#78](https://github.com/OpenCanoeTiming/c123-server/issues/78)

## [0.12.1](https://github.com/OpenCanoeTiming/c123-server/compare/v0.12.0...v0.12.1) (2026-09-17)


### Bug Fixes

* add PATCH to CORS Access-Control-Allow-Methods ([#163](https://github.com/OpenCanoeTiming/c123-server/issues/163)) ([5953e39](https://github.com/OpenCanoeTiming/c123-server/commit/5953e398b2f8e8104c3f9e34109c2d2a0cf84dc5)), closes [#162](https://github.com/OpenCanoeTiming/c123-server/issues/162)

## [0.12.0](https://github.com/OpenCanoeTiming/c123-server/compare/v0.11.3...v0.12.0) (2026-08-03)


### Features

* penalty check persistence (REST API + WS broadcast) ([#24](https://github.com/OpenCanoeTiming/c123-server/issues/24)) ([41a0881](https://github.com/OpenCanoeTiming/c123-server/commit/41a08811406ca3df88ecbcecd0c404e83f6de048)), closes [#6](https://github.com/OpenCanoeTiming/c123-server/issues/6) [#23](https://github.com/OpenCanoeTiming/c123-server/issues/23)

## [0.11.3](https://github.com/OpenCanoeTiming/c123-server/compare/v0.11.2...v0.11.3) (2026-08-02)


### Bug Fixes

* remove deprecated baseUrl from tsconfig (TS 6.0 compat) ([ee0b0e2](https://github.com/OpenCanoeTiming/c123-server/commit/ee0b0e2bfb6945a250791cee9a75a986dd122d50))
* serve dashboard from dot-directory paths and enable CI test step ([#143](https://github.com/OpenCanoeTiming/c123-server/issues/143)) ([9c6167a](https://github.com/OpenCanoeTiming/c123-server/commit/9c6167adf53ea0f04534d35edd1eaf0016474ca4)), closes [#142](https://github.com/OpenCanoeTiming/c123-server/issues/142)

## [0.11.2](https://github.com/OpenCanoeTiming/c123-server/compare/v0.11.1...v0.11.2) (2026-04-29)


### Bug Fixes

* trim bib at XML extraction boundary ([#94](https://github.com/OpenCanoeTiming/c123-server/issues/94)) ([8a4a0d9](https://github.com/OpenCanoeTiming/c123-server/commit/8a4a0d9bbf90f9ec98b6d8e492efa809ee1f6723))

## [0.11.1](https://github.com/OpenCanoeTiming/c123-server/compare/v0.11.0...v0.11.1) (2026-04-22)


### Bug Fixes

* **live:** pulse circuit breaker + latest-wins guard on results ([#92](https://github.com/OpenCanoeTiming/c123-server/issues/92)) ([86f37ac](https://github.com/OpenCanoeTiming/c123-server/commit/86f37accc08a0bcd0bd4fbb940ae44e9e402c954))

## [0.11.0](https://github.com/OpenCanoeTiming/c123-server/compare/v0.10.0...v0.11.0) (2026-04-21)


### Features

* add browseAfterHighlight param to admin UI and client config ([#90](https://github.com/OpenCanoeTiming/c123-server/issues/90)) ([310635b](https://github.com/OpenCanoeTiming/c123-server/commit/310635bcf452ab4a9515eede9114821ed060d434))

## [0.10.0](https://github.com/OpenCanoeTiming/c123-server/compare/v0.9.3...v0.10.0) (2026-04-21)


### Features

* add gates and courseNr fields to REST API results and schedule ([#87](https://github.com/OpenCanoeTiming/c123-server/issues/87)) ([c3d6a90](https://github.com/OpenCanoeTiming/c123-server/commit/c3d6a90f44f9349430c5badcace5e566bf452a3d))

## [0.9.3](https://github.com/OpenCanoeTiming/c123-server/compare/v0.9.2...v0.9.3) (2026-04-21)


### Bug Fixes

* always send scrollToFinished value when saving client config ([1cc018a](https://github.com/OpenCanoeTiming/c123-server/commit/1cc018ae5942e8bab5234e6b6785cb6bfc9f6108)), closes [#83](https://github.com/OpenCanoeTiming/c123-server/issues/83)

## [0.9.2](https://github.com/OpenCanoeTiming/c123-server/compare/v0.9.1...v0.9.2) (2026-04-21)


### Bug Fixes

* fetch correct event status when reconnecting to existing live event ([#84](https://github.com/OpenCanoeTiming/c123-server/issues/84)) ([9ba0ba9](https://github.com/OpenCanoeTiming/c123-server/commit/9ba0ba9172b15f925900f13bb033e5261555a40d)), closes [#79](https://github.com/OpenCanoeTiming/c123-server/issues/79)
