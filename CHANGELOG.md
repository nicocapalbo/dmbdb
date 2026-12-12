# Changelog

## [1.93.0](https://github.com/nicocapalbo/dmbdb/compare/v1.92.1...v1.93.0) (2026-12-12)


### ✨ Features

* integrate Silo Server dashboard and embedded UI ([c6b6a74](https://github.com/nicocapalbo/dmbdb/commit/c6b6a742979db56fdefad17d4b5806ca81c124b3))
* **sabnzbd:** add manual optional-service dashboard support ([6324602](https://github.com/nicocapalbo/dmbdb/commit/6324602453b4d31e253bf3310b685f221d95a6bd))
* **setup:** add persistent checklist dismissal ([eb2b77a](https://github.com/nicocapalbo/dmbdb/commit/eb2b77a54d80661ad07590120f7e649c25508cf1))
* **setup:** show one-shot Silo settings agreements and runtime proof ([9987d06](https://github.com/nicocapalbo/dmbdb/commit/9987d065454e1ca27b05e8d66a3306e049ad89af))


### 🐛 Bug Fixes

* **infinidysk:** distinguish completed recovery from historical warnings ([1818c53](https://github.com/nicocapalbo/dmbdb/commit/1818c5327abd3d95e427babe27194f2b66d321ae)), closes [#424](https://github.com/nicocapalbo/dmbdb/issues/424)
* **migration:** disclose Seerr invalid-date normalization ([eb4519f](https://github.com/nicocapalbo/dmbdb/commit/eb4519f78b845443b370c41fd9aea4c3e3622a16))
* **setup:** clarify apply results and browse library folders ([f25c34d](https://github.com/nicocapalbo/dmbdb/commit/f25c34da769f23447f861f37d27ba467d3b2440f))
* show blocked installations and retry the saved setup ([7ab65d7](https://github.com/nicocapalbo/dmbdb/commit/7ab65d733648bca919575fa556fd3a49c8efa1d8))


### 🤡 Other Changes

* **deps:** bump actions/setup-node ([#302](https://github.com/nicocapalbo/dmbdb/issues/302)) ([fd18c82](https://github.com/nicocapalbo/dmbdb/commit/fd18c82d82671b8e94af56dbfc6da9a12be785d5))
* **deps:** bump the github-actions group with 2 updates ([#300](https://github.com/nicocapalbo/dmbdb/issues/300)) ([0819889](https://github.com/nicocapalbo/dmbdb/commit/0819889082bc82df79fbb3a72e7f6635d78de920))
* **deps:** bump the npm-minor-and-patch group with 7 updates ([#303](https://github.com/nicocapalbo/dmbdb/issues/303)) ([0d42f12](https://github.com/nicocapalbo/dmbdb/commit/0d42f1229963fed543294c28aa8cdfabe4fb7f2f))
* **deps:** update validated frontend dependencies ([#301](https://github.com/nicocapalbo/dmbdb/issues/301)) ([ed49534](https://github.com/nicocapalbo/dmbdb/commit/ed4953419d115ef48c8db50396d3039100cedbe4))
* **dev:** reconcile release and development histories ([cef3878](https://github.com/nicocapalbo/dmbdb/commit/cef3878bad78a2932adeeb247130905bd34a7b99))
* **dev:** track next release 1.92.2 ([56c62b2](https://github.com/nicocapalbo/dmbdb/commit/56c62b2bfcd2eeedb4ef992c620202446bad1660))
* **dev:** track next release 1.92.2 ([0d8283f](https://github.com/nicocapalbo/dmbdb/commit/0d8283fa10e3687fc218edde92649a13ec4c3ee6))
* **dev:** track next release 1.93.0 ([58128ab](https://github.com/nicocapalbo/dmbdb/commit/58128ab300844371151ff8e9b98b87d9ceb894d6))


### 🛠️ Build System

* **dev:** repair version calculator audit ([b5e4399](https://github.com/nicocapalbo/dmbdb/commit/b5e439934fa0a83e3d8adc30f54aa73cb71b0155))

## [1.92.1](https://github.com/nicocapalbo/dmbdb/compare/v1.92.0...v1.92.1) (2026-12-01)


### 🐛 Bug Fixes

* **backups:** defer service discovery and share in-flight requests ([fc7c7f5](https://github.com/nicocapalbo/dmbdb/commit/fc7c7f5e883d906234bff9760bb29faa5e0d7f59))


### 🤡 Other Changes

* **dev:** track next release 1.92.1 ([eb80c7f](https://github.com/nicocapalbo/dmbdb/commit/eb80c7f68a962c4c954997f2a6574178fdeddd50))
* **dev:** track next release 1.92.1 ([6827454](https://github.com/nicocapalbo/dmbdb/commit/68274546b6f9aa2dd5672a66e7b476418cc8bb91))

## [1.92.0](https://github.com/nicocapalbo/dmbdb/compare/v1.91.0...v1.92.0) (2026-11-30)


### ✨ Features

* add selected-service backup and restore controls ([6bbf57d](https://github.com/nicocapalbo/dmbdb/commit/6bbf57d0af29fc32d12b8424d8c841ac39aa8ae7))
* **audiobookshelf:** add dashboard support and onboarding categories ([4b9c009](https://github.com/nicocapalbo/dmbdb/commit/4b9c00962b43f7a9ea27334838c1cd946809ca0d))
* **backups:** add direct start and reconcile job status ([a0799f3](https://github.com/nicocapalbo/dmbdb/commit/a0799f3e6e9941595ee4b570928db4bae7fb0ada))
* **backups:** add guarded destination management client ([7ac2318](https://github.com/nicocapalbo/dmbdb/commit/7ac2318095ba6e2e39f65ffb500a6940f6dd65da))
* **backups:** add installation backup and restore controls ([3479bbd](https://github.com/nicocapalbo/dmbdb/commit/3479bbd6f485ca56fd211124da22f48f16ca74cc))
* **backups:** expose preview progress and archive format controls ([9cb34e0](https://github.com/nicocapalbo/dmbdb/commit/9cb34e041c83c8a2b13f35030dc2656c9ae55d8e))
* **backups:** manage registered destinations in backup settings ([0143aa5](https://github.com/nicocapalbo/dmbdb/commit/0143aa58a86c13a5d8b5684e2d60b53182fbb415))
* **backups:** select registered storage for symlink snapshots ([ecae2c3](https://github.com/nicocapalbo/dmbdb/commit/ecae2c3cf47a64e914594ff90e5dde7a04a52596))
* **backups:** show cancellation, progress and saved archive receipts ([83d7c6b](https://github.com/nicocapalbo/dmbdb/commit/83d7c6b62501f494d1a021686e2051b7f09a533c))
* **backups:** simplify installation backup and restore settings ([7842568](https://github.com/nicocapalbo/dmbdb/commit/7842568f7f418147ba0f3768b18d9da3fe92fa41))
* **backups:** track operations and validate archive reviews ([8cf76ed](https://github.com/nicocapalbo/dmbdb/commit/8cf76ed5a220f60eda333971644333cb5a040a0a))
* **clyde:** support native setup and preserve legacy configuration ([7b4ff62](https://github.com/nicocapalbo/dmbdb/commit/7b4ff62a25e634db0b9fee1ae46933f2528c8459))
* embed InfiniDysk v2 and dismiss completed migration notices ([ead2bbd](https://github.com/nicocapalbo/dmbdb/commit/ead2bbdbfa095427e7f1d3615691141c9cc4f5b8))
* **frontend:** show installed development source in the sidebar ([a8eb1ea](https://github.com/nicocapalbo/dmbdb/commit/a8eb1ea7a94bfeab6fe11df3c29647e71e8ebc6f))
* **infinidysk:** add archive storage and v1 retirement controls ([55329d8](https://github.com/nicocapalbo/dmbdb/commit/55329d814ffa01092856f6ef9db5d14bd617be13))
* **infinidysk:** guide external blob staging migrations ([f485c56](https://github.com/nicocapalbo/dmbdb/commit/f485c56344425cf2d45bf5f92a309f6532c2ce26))
* **infinidysk:** guide low-space migration and skipped-item review ([9f29507](https://github.com/nicocapalbo/dmbdb/commit/9f295078ad3b83e540f8b6002694772e867460c2))
* **infinidysk:** offer reviewed omission of queued downloads ([663d8a3](https://github.com/nicocapalbo/dmbdb/commit/663d8a358e291e33a9f357c1db110a08bfa14264))
* **infinidysk:** prepare once and activate reviewed candidate ([f670c7d](https://github.com/nicocapalbo/dmbdb/commit/f670c7d49cd7ae2374761e32785d1ca663f60172))
* **infinidysk:** reconnect asynchronous migration previews ([05bba28](https://github.com/nicocapalbo/dmbdb/commit/05bba28697522abb4b3e7b13a4e9b31d371108bb))
* **infinidysk:** report migration I/O progress and integrity checks ([55495e8](https://github.com/nicocapalbo/dmbdb/commit/55495e8be646ecb0e79824afab43ad03f52ecdcb))
* **infinidysk:** retain provider diagnostics in migration results ([10ea6dd](https://github.com/nicocapalbo/dmbdb/commit/10ea6ddafced991b51b9378d3c6081b33987631e))
* **infinidysk:** show live migration stages and storage costs ([dd1a7c5](https://github.com/nicocapalbo/dmbdb/commit/dd1a7c5b08de0ca775ec15c24409fac3b0eb05eb))
* **infinidysk:** show measured scan estimates ([6ece7f9](https://github.com/nicocapalbo/dmbdb/commit/6ece7f9c31a803c464d4303fcb28783c4a9a666d))
* **infinidysk:** show migration storage requirements ([896fd54](https://github.com/nicocapalbo/dmbdb/commit/896fd541837e677e5da4a15e0c2a6a7fa5013870))
* **infinidysk:** validate migration recovery and omission reviews ([f0f02f5](https://github.com/nicocapalbo/dmbdb/commit/f0f02f5b87c6ff293d2dea42ea396b7f3828dcaa))
* **onboarding:** guide app connections after installation ([836c92e](https://github.com/nicocapalbo/dmbdb/commit/836c92e776b0b9c12aa2c8423aad51520d9f5b5a))
* **settings:** add remembered sections and service utility shortcuts ([dde6eb7](https://github.com/nicocapalbo/dmbdb/commit/dde6eb7c03a87a7e8522911ccb0da34e23814134))
* **setup:** add retained checklists and native runtime handoff ([7d84a59](https://github.com/nicocapalbo/dmbdb/commit/7d84a59b20f208efc187a05ad9cb26856bca4dbd))
* **versioning:** calculate frontend dev versions from stable releases ([3bf4882](https://github.com/nicocapalbo/dmbdb/commit/3bf4882adb4d3c44d77e0a8781728ad5d3d6a075))
* **versioning:** synchronize frontend dev source metadata ([1308092](https://github.com/nicocapalbo/dmbdb/commit/1308092c86ff212188ec719e07103ecb2927a08c))


### 🐛 Bug Fixes

* **auth:** bound token refresh during backend recovery ([dfeb599](https://github.com/nicocapalbo/dmbdb/commit/dfeb59988bf2e01e6a6134c6611eef143adf8b3c))
* **auth:** constrain post-login redirects to the dashboard origin ([855c9d6](https://github.com/nicocapalbo/dmbdb/commit/855c9d6e5c688892320a3b909329f9424c04f3d1))
* **backups:** expose defaults and retain storage errors ([627aec4](https://github.com/nicocapalbo/dmbdb/commit/627aec497a850f581fdd5742ac68cb9723e3c7dd))
* **backups:** wait for complete backup and restore admission ([c06bfe0](https://github.com/nicocapalbo/dmbdb/commit/c06bfe0ac406eab067eaef19842b1294c2e3e6e3))
* **frontend:** identify development builds in About ([ce5c073](https://github.com/nicocapalbo/dmbdb/commit/ce5c07332538a22e6029a1f93977c13f5779df4e))
* **infinidysk:** clarify when database conversion awaits approval ([b7c858a](https://github.com/nicocapalbo/dmbdb/commit/b7c858a4c60f621144a90c8bb2b83eb7cb2449f4))
* **infinidysk:** describe automatic restoration neutrally ([1776a9e](https://github.com/nicocapalbo/dmbdb/commit/1776a9e90eee63bad63c4a2f397da37ae2f48afc))
* **infinidysk:** explain enforced compatibility authentication ([3455904](https://github.com/nicocapalbo/dmbdb/commit/34559044d82c4adc5e7baa3b5f5a554482780011))
* **infinidysk:** expose guarded cancellation and clear recovery progress ([5e90dc3](https://github.com/nicocapalbo/dmbdb/commit/5e90dc38b88a8c4f14ed2cd35582b70bdb172041))
* **infinidysk:** format fractional migration transfer rates ([603b61e](https://github.com/nicocapalbo/dmbdb/commit/603b61eab55fec56d4d7efc01fd30c526f22e2e8))
* **infinidysk:** guide retained v2 and database recovery ([5e11f75](https://github.com/nicocapalbo/dmbdb/commit/5e11f75e977e49173de63d23bdd75d6f87ce215f))
* **infinidysk:** honor backend rehearsal states ([cb71929](https://github.com/nicocapalbo/dmbdb/commit/cb719298d6a0a0e177509651ed687d08ce2abea6))
* **infinidysk:** prepare managed databases and restore embedded routing ([0c41021](https://github.com/nicocapalbo/dmbdb/commit/0c410216149c1424f32aa17fba3f5c6969513241))
* **infinidysk:** refresh and reconcile migration progress ([a287edd](https://github.com/nicocapalbo/dmbdb/commit/a287edd0c72f533b6000da9e80d4e6d854f33276))
* **infinidysk:** reveal migration progress and clarify results ([cb83802](https://github.com/nicocapalbo/dmbdb/commit/cb83802c0f9f65f563e374ca3d08b34a20fbc9fe))
* **infinidysk:** review omissions and retry paused migration steps ([9a6a3be](https://github.com/nicocapalbo/dmbdb/commit/9a6a3bef193746178c47e118f5603490f10f77c1))
* **infinidysk:** show database conversion progress after timeouts ([add3368](https://github.com/nicocapalbo/dmbdb/commit/add33689f71073d5c52d8eb7e33d9ec26ffd7496))
* **infinidysk:** show safe request failure details ([b8bf27d](https://github.com/nicocapalbo/dmbdb/commit/b8bf27dedeccd99d5a21417a83bb3b39e5bfcc4a))
* **infinidysk:** suppress unreliable snapshot estimates ([62705fc](https://github.com/nicocapalbo/dmbdb/commit/62705fc11fe85b6fd26667ad3d54f6f904e6136a))
* **logs:** parse InfiniDysk v2 tracing records ([5c117d0](https://github.com/nicocapalbo/dmbdb/commit/5c117d02183b6965e1ea1b0d171992b77026cf89))
* make InfiniDysk 2 upgrade invitations dismissible ([a220206](https://github.com/nicocapalbo/dmbdb/commit/a220206ccd9d8832740b0dcb379386349846a1bb))
* **proxy:** retain InfiniDysk v1 embedding on stable DUMB ([1b33797](https://github.com/nicocapalbo/dmbdb/commit/1b33797c40223a998d1880527c2484351e92f4e0))
* **settings:** prefer GHCR for DUMB container link ([1e4f821](https://github.com/nicocapalbo/dmbdb/commit/1e4f82145329d936845277ff3388a24bc2ccb66e))
* **setup:** collapse and organize the saved setup checklist ([b1e1ddf](https://github.com/nicocapalbo/dmbdb/commit/b1e1ddf344bbbed293f6497c00b47c11b8f3bce5))
* **setup:** explain unavailable checklists and startup readiness ([dbc0fe1](https://github.com/nicocapalbo/dmbdb/commit/dbc0fe1602f7e04f312a83a71270bc2dd5f62b84))
* **setup:** preserve checklist state during backup holds ([f0339cc](https://github.com/nicocapalbo/dmbdb/commit/f0339cc59e920f42e55e259d90f75a1e7b1ea637))
* show post-import migration verification progress ([b95f895](https://github.com/nicocapalbo/dmbdb/commit/b95f89589d475dc572ae98a0e76f113757a01d53))
* **startup:** distinguish prepared migration maintenance ([dd64fe5](https://github.com/nicocapalbo/dmbdb/commit/dd64fe597593044772d8e658f844715aecd86214))
* **status:** reconcile service availability during backups ([3335831](https://github.com/nicocapalbo/dmbdb/commit/3335831326d61ac4eafe22a1c4c85ed739e5711a))
* **updates:** hide stale stable frontend notices ([924e4e0](https://github.com/nicocapalbo/dmbdb/commit/924e4e0a0a53fdc613c1563d3ebafe6d7fda5072))
* use standard release controls for InfiniDysk v2 ([2f3a52a](https://github.com/nicocapalbo/dmbdb/commit/2f3a52a75a5e65dbf1c70bc41bdb6d7223324051))


### 🤡 Other Changes

* **deps:** bump the github-actions group with 2 updates ([#293](https://github.com/nicocapalbo/dmbdb/issues/293)) ([c95785c](https://github.com/nicocapalbo/dmbdb/commit/c95785cf6d287a61dd4d622adbf70e7142f3342b))
* **deps:** bump the github-actions group with 2 updates ([#296](https://github.com/nicocapalbo/dmbdb/issues/296)) ([85cf657](https://github.com/nicocapalbo/dmbdb/commit/85cf65711ef23ca70701e0bd457598e26d23c927))
* **deps:** bump the npm-minor-and-patch group with 6 updates ([#294](https://github.com/nicocapalbo/dmbdb/issues/294)) ([9218d9f](https://github.com/nicocapalbo/dmbdb/commit/9218d9f6ed9cd7194a90340c8cef0c699c903fd7))
* **deps:** bump the npm-minor-and-patch group with 7 updates ([0d92702](https://github.com/nicocapalbo/dmbdb/commit/0d92702e6e7248b72bff0046b87fb06ab82e83b4))
* **deps:** bump the npm-minor-and-patch group with 7 updates ([#297](https://github.com/nicocapalbo/dmbdb/issues/297)) ([560e0be](https://github.com/nicocapalbo/dmbdb/commit/560e0be5b0c1bc79ec247f1644c1aab5df798c2d))
* **deps:** merge reviewed frontend dependency updates ([#295](https://github.com/nicocapalbo/dmbdb/issues/295)) ([e1e7a19](https://github.com/nicocapalbo/dmbdb/commit/e1e7a198962b5752610f79fa849f6fdc57aa0c6d))
* **dev:** track next release 1.92.0 ([878c367](https://github.com/nicocapalbo/dmbdb/commit/878c3672c506f3c947c6042ed60365ad0db2bde9))

## [1.91.0](https://github.com/nicocapalbo/dmbdb/compare/v1.90.0...v1.91.0) (2026-11-09)


### ✨ Features

* **infinidysk:** add guided v2 migration and native storage tools ([faa4e38](https://github.com/nicocapalbo/dmbdb/commit/faa4e38a7fcc077206356d885866703176d269c8))


### 🐛 Bug Fixes

* **updates:** keep update notices readable in light themes ([#284](https://github.com/nicocapalbo/dmbdb/issues/284)) ([fe68f7f](https://github.com/nicocapalbo/dmbdb/commit/fe68f7fec41c4f971dd8985d21340a21b1c2e998))


### 🤡 Other Changes

* **deps:** update frontend dependencies ([#291](https://github.com/nicocapalbo/dmbdb/issues/291)) ([beefc68](https://github.com/nicocapalbo/dmbdb/commit/beefc68e663fd6793a43a2b6a806eb1233e9edf9))
* **deps:** update GitHub Actions pins ([#290](https://github.com/nicocapalbo/dmbdb/issues/290)) ([e9fe967](https://github.com/nicocapalbo/dmbdb/commit/e9fe9676fc5832f4ece07bd40cc14eab4f2de14a))
* **deps:** update VueUse and patch inherited dependency advisories ([#286](https://github.com/nicocapalbo/dmbdb/issues/286)) ([ef74eb2](https://github.com/nicocapalbo/dmbdb/commit/ef74eb2d612325182e9314df7f8d08e48236ca21))

## [1.90.0](https://github.com/nicocapalbo/dmbdb/compare/v1.89.0...v1.90.0) (2026-10-14)


### ✨ Features

* **whisparr:** add saved-library version switching controls ([570623f](https://github.com/nicocapalbo/dmbdb/commit/570623f497d9a97a7d76a19432f7a48b567252ca))

## [1.89.0](https://github.com/nicocapalbo/dmbdb/compare/v1.88.3...v1.89.0) (2026-10-13)


### ✨ Features

* **onboarding:** expose Whisparr v2 and Eros selection ([7f1d66b](https://github.com/nicocapalbo/dmbdb/commit/7f1d66b93a1a9c1d08d2fcfd33a8d99c8e24a663))

## [1.88.3](https://github.com/nicocapalbo/dmbdb/compare/v1.88.2...v1.88.3) (2026-10-12)


### 🐛 Bug Fixes

* **build:** reject unsupported Node before frontend preparation ([0d60a95](https://github.com/nicocapalbo/dmbdb/commit/0d60a951af76a373e419b479b06f85af2a468cac))

## [1.88.2](https://github.com/nicocapalbo/dmbdb/compare/v1.88.1...v1.88.2) (2026-10-12)


### 🐛 Bug Fixes

* **proxy:** preserve Jellyfin and Emby API paths in embedded UIs ([909ce8c](https://github.com/nicocapalbo/dmbdb/commit/909ce8c22f67296c928975c4c2dee719ee146f0a))
* **proxy:** scope embedded workers and retire legacy root registrations ([862eb3c](https://github.com/nicocapalbo/dmbdb/commit/862eb3c14585489189ff7886028b8341978e2375))
* **sidebar:** make the show/hide toggle larger and easier to find ([#278](https://github.com/nicocapalbo/dmbdb/issues/278)) ([cfc10fa](https://github.com/nicocapalbo/dmbdb/commit/cfc10faec49ff993b96ac182ea76eb7763260cd1))


### 🤡 Other Changes

* **deps:** bump the github-actions group with 2 updates ([#275](https://github.com/nicocapalbo/dmbdb/issues/275)) ([3d19d9b](https://github.com/nicocapalbo/dmbdb/commit/3d19d9b6b8fdc63bead6060e457463119b25a6d5))
* **deps:** refresh frontend dependencies and build requirements ([#279](https://github.com/nicocapalbo/dmbdb/issues/279)) ([a0bdf0c](https://github.com/nicocapalbo/dmbdb/commit/a0bdf0ccfbda3f8c3eb6cfe69e0b662365575c7d))
* **deps:** upgrade Mermaid with compatible graph rendering ([#274](https://github.com/nicocapalbo/dmbdb/issues/274)) ([1493136](https://github.com/nicocapalbo/dmbdb/commit/1493136d145464000701b0a8b8c9c13a683bb2e2))

## [1.88.1](https://github.com/nicocapalbo/dmbdb/compare/v1.88.0...v1.88.1) (2026-09-10)


### 🐛 Bug Fixes

* **proxy:** preserve embedded service routing across tabs and navigation ([3b260b5](https://github.com/nicocapalbo/dmbdb/commit/3b260b5012ae64b5d7918384077561226f1ea5d5))


### 🤡 Other Changes

* **deps:** bump the github-actions group across 1 directory with 3 updates ([#272](https://github.com/nicocapalbo/dmbdb/issues/272)) ([80f0a2f](https://github.com/nicocapalbo/dmbdb/commit/80f0a2f30f82856885ec79dec6bdb2240e23db56))
* **deps:** update frontend dependencies and CodeQL actions ([4960610](https://github.com/nicocapalbo/dmbdb/commit/4960610afd952f102966351527c7f241ce9a4556))

## [1.88.0](https://github.com/nicocapalbo/dmbdb/compare/v1.87.0...v1.88.0) (2026-08-22)


### ✨ Features

* **infinidysk:** add guarded PostgreSQL migration and cleanup UI ([ff9b5a1](https://github.com/nicocapalbo/dmbdb/commit/ff9b5a197b66d187c267df53ab283d1a143acca4))

## [1.87.0](https://github.com/nicocapalbo/dmbdb/compare/v1.86.2...v1.87.0) (2026-08-20)


### ✨ Features

* **aiostreams:** add onboarding and embedded UI support ([26eb0cb](https://github.com/nicocapalbo/dmbdb/commit/26eb0cb1bb1fe504d23df63d125f27e290dcf710))

## [1.86.2](https://github.com/nicocapalbo/dmbdb/compare/v1.86.1...v1.86.2) (2026-08-19)


### 🐛 Bug Fixes

* **infinidysk:** hide migration controls for empty job responses ([ea9ce9c](https://github.com/nicocapalbo/dmbdb/commit/ea9ce9c6c09f9545a98dca5bc052d78d3e47fac5))

## [1.86.1](https://github.com/nicocapalbo/dmbdb/compare/v1.86.0...v1.86.1) (2026-08-17)


### 🐛 Bug Fixes

* **infinidysk:** stop replaying completed migration notifications ([88cac39](https://github.com/nicocapalbo/dmbdb/commit/88cac3992e08d46a6310feaa662baaa12d905830))

## [1.86.0](https://github.com/nicocapalbo/dmbdb/compare/v1.85.0...v1.86.0) (2026-08-14)


### ✨ Features

* **infinidysk:** expose complete migration impact and follow-up checklist ([3b322d4](https://github.com/nicocapalbo/dmbdb/commit/3b322d4acca4cc6bfc9d6981b8cf535f2f9ac601))

## [1.85.0](https://github.com/nicocapalbo/dmbdb/compare/v1.84.0...v1.85.0) (2026-08-14)


### ✨ Features

* **infinidysk:** surface inferred services and recovery guidance ([b15c743](https://github.com/nicocapalbo/dmbdb/commit/b15c7439952f62be2f373839e055ba73537ec20a))

## [1.84.0](https://github.com/nicocapalbo/dmbdb/compare/v1.83.0...v1.84.0) (2026-08-13)


### ✨ Features

* **migration:** add guarded InfiniDysk quiescence controls ([a43ae91](https://github.com/nicocapalbo/dmbdb/commit/a43ae91adb58f9e15b27796976b3520958ac7da7))


### 🐛 Bug Fixes

* **config:** prevent blank enabled release selections ([1dc7ced](https://github.com/nicocapalbo/dmbdb/commit/1dc7ced84644fb7c9c30c162e62b4e6700ec4f06))

## [1.83.0](https://github.com/nicocapalbo/dmbdb/compare/v1.82.1...v1.83.0) (2026-08-13)


### ✨ Features

* **infinidysk:** add persistent migration workflow ([2cd8b3d](https://github.com/nicocapalbo/dmbdb/commit/2cd8b3d9359f391da8a0273501a8d5092e16e0ef))

## [1.82.1](https://github.com/nicocapalbo/dmbdb/compare/v1.82.0...v1.82.1) (2026-08-11)


### 🐛 Bug Fixes

* **updates:** expose configured installs from saved service settings ([c407ed5](https://github.com/nicocapalbo/dmbdb/commit/c407ed5fa448422263d36be4577023ba8ccc4a25))

## [1.82.0](https://github.com/nicocapalbo/dmbdb/compare/v1.81.0...v1.82.0) (2026-08-11)


### ✨ Features

* **infinidysk:** show install provenance in update details ([bd1447e](https://github.com/nicocapalbo/dmbdb/commit/bd1447e9ff1792b65faf3cfbdae11ea4b16fcc7a))

## [1.81.0](https://github.com/nicocapalbo/dmbdb/compare/v1.80.0...v1.81.0) (2026-08-10)


### ✨ Features

* **logging:** add runtime DEBUG toggle to DUMB API config ([af7314b](https://github.com/nicocapalbo/dmbdb/commit/af7314b006f1d13f54d8d32a2fe8c217a1fcaba9))
* **updates:** surface retained project update status ([6684b9e](https://github.com/nicocapalbo/dmbdb/commit/6684b9e516cb79db0e4086031f82ed2b8b99d21b))


### 🐛 Bug Fixes

* **updates:** reconnect gracefully after frontend self-updates ([8c6983e](https://github.com/nicocapalbo/dmbdb/commit/8c6983eee7cbec8271c09d172ee71f6436837700))

## [1.80.0](https://github.com/nicocapalbo/dmbdb/compare/v1.79.0...v1.80.0) (2026-08-07)


### ✨ Features

* **service-pages:** consolidate controls into responsive tools menu ([bb874d9](https://github.com/nicocapalbo/dmbdb/commit/bb874d958c336648af79448b302d3fda2f490540))


### 🤡 Other Changes

* **deps:** bump the github-actions group with 3 updates- [#253](https://github.com/nicocapalbo/dmbdb/issues/253) ([7be4507](https://github.com/nicocapalbo/dmbdb/commit/7be45077f09bdc7b50c12e8154198ef8a75abf6b))
* **deps:** bump the npm-minor-and-patch group with 8 updates ([c38f29f](https://github.com/nicocapalbo/dmbdb/commit/c38f29fb27f87eed23d6f1e5c1f467c0c4195a6d)), closes [#252](https://github.com/nicocapalbo/dmbdb/issues/252)

## [1.79.0](https://github.com/nicocapalbo/dmbdb/compare/v1.78.0...v1.79.0) (2026-08-07)


### ✨ Features

* **services:** add service reset and removal workflow ([aa7e6bf](https://github.com/nicocapalbo/dmbdb/commit/aa7e6bfc0cbf2996c5c31a01997c91be79c58164))


### 🐛 Bug Fixes

* **proxy:** keep NzbDAV playback routes inside embedded UI ([477302c](https://github.com/nicocapalbo/dmbdb/commit/477302c7a64de79e320ed9f14da8c2a125179de0))

## [1.78.0](https://github.com/nicocapalbo/dmbdb/compare/v1.77.0...v1.78.0) (2026-08-05)


### ✨ Features

* **updates:** add cache management and persistent update progress ([c8edba3](https://github.com/nicocapalbo/dmbdb/commit/c8edba331fd36b590a9065cb55ab3ab41c3cba60))

## [1.77.0](https://github.com/nicocapalbo/dmbdb/compare/v1.76.0...v1.77.0) (2026-08-04)


### ✨ Features

* **dashboard:** surface scheduled check-only updates ([ca8f01c](https://github.com/nicocapalbo/dmbdb/commit/ca8f01cb61dd52335841230178ec8631e43f9756))

## [1.76.0](https://github.com/nicocapalbo/dmbdb/compare/v1.75.0...v1.76.0) (2026-08-04)


### ✨ Features

* **logs:** support Profilarr v2 structured output ([0dfa4c0](https://github.com/nicocapalbo/dmbdb/commit/0dfa4c0d37270fa0a0c8cb538a20dc4ccc5d2707))

## [1.75.0](https://github.com/nicocapalbo/dmbdb/compare/v1.74.0...v1.75.0) (2026-08-04)


### ✨ Features

* **media-protection:** add outage safeguards and Plex library controls ([358813a](https://github.com/nicocapalbo/dmbdb/commit/358813a604fa70b86c4789488f54b3c8d530d2f2))

## [1.74.0](https://github.com/nicocapalbo/dmbdb/compare/v1.73.0...v1.74.0) (2026-08-04)


### ✨ Features

* **dashboard:** add selective multi-service update management ([55864cb](https://github.com/nicocapalbo/dmbdb/commit/55864cb5a63ecb6dff3a70d44b019e22476e2047))
* **rclone:** clarify optimizer setting roles and provider evidence ([fd08e77](https://github.com/nicocapalbo/dmbdb/commit/fd08e778ae98ba13ac912e0eb72d6aedce1f0dda))

## [1.73.0](https://github.com/nicocapalbo/dmbdb/compare/v1.72.0...v1.73.0) (2026-08-03)


### ✨ Features

* **rclone:** show complete optimizer comparisons and cleanup status ([89c77ec](https://github.com/nicocapalbo/dmbdb/commit/89c77ecf4dec4680160b8cd6a3b3d493afedf93e))

## [1.72.0](https://github.com/nicocapalbo/dmbdb/compare/v1.71.1...v1.72.0) (2026-08-03)


### ✨ Features

* **rclone:** improve optimizer guidance and result context ([84ffb6d](https://github.com/nicocapalbo/dmbdb/commit/84ffb6d9ea32947962360e3b36c2e2f184824ba6))

## [1.71.1](https://github.com/nicocapalbo/dmbdb/compare/v1.71.0...v1.71.1) (2026-08-03)


### 🐛 Bug Fixes

* **rclone:** clarify optimizer discovery and idle requirements ([53f5bc8](https://github.com/nicocapalbo/dmbdb/commit/53f5bc8fe850a8726be11ba9bce4828e42c1800a))

## [1.71.0](https://github.com/nicocapalbo/dmbdb/compare/v1.70.1...v1.71.0) (2026-08-03)


### ✨ Features

* **services:** add NzbDAV rclone optimization workflow ([3a8fa9e](https://github.com/nicocapalbo/dmbdb/commit/3a8fa9e447708c418b85c4ae08f93e77a8899067))

## [1.70.1](https://github.com/nicocapalbo/dmbdb/compare/v1.70.0...v1.70.1) (2026-08-01)


### 🐛 Bug Fixes

* **logs:** handle rollover generations and attached service formats ([cdf8bbd](https://github.com/nicocapalbo/dmbdb/commit/cdf8bbd70828e797ba7db43e9942cf55094e46f3))

## [1.70.0](https://github.com/nicocapalbo/dmbdb/compare/v1.69.0...v1.70.0) (2026-07-31)


### ✨ Features

* **auth:** add guided Authelia setup and OIDC management ([1e13f45](https://github.com/nicocapalbo/dmbdb/commit/1e13f45a1712af90fdff5a371e9fc5104aeb38f4))

## [1.69.0](https://github.com/nicocapalbo/dmbdb/compare/v1.68.0...v1.69.0) (2026-07-29)


### ✨ Features

* **health:** display structured managed-service health states ([5f4fd6e](https://github.com/nicocapalbo/dmbdb/commit/5f4fd6efa760ccb2da5c42b15e1d9fa23d253d5a))
* **service-page:** add service sponsor action ([5364cca](https://github.com/nicocapalbo/dmbdb/commit/5364ccaa97e7d6aa069c8108c22a39ea64f856de))


### 🐛 Bug Fixes

* **mediastorm:** update first-login password replacement guidance ([d08c3d3](https://github.com/nicocapalbo/dmbdb/commit/d08c3d36130b843482690f7620459ba5087f8388))
* **proxy:** isolate NzbDAV embedded routes from DUMB APIs ([2d4ff39](https://github.com/nicocapalbo/dmbdb/commit/2d4ff394de6b096ee5948446ed1f08a98f4dd4ee))
* **security:** harden backend-derived frontend rendering ([c6623ec](https://github.com/nicocapalbo/dmbdb/commit/c6623ec6dbad08e1fc3573e77298aaa49641d52c))


### 🤡 Other Changes

* **deps:** bump @vueuse/core from 14.3.0 to 14.4.0 ([#237](https://github.com/nicocapalbo/dmbdb/issues/237)) ([c3ba1b3](https://github.com/nicocapalbo/dmbdb/commit/c3ba1b39c3e40fefb988ff7573ac3577f215711e))
* **deps:** bump the github-actions group across 1 directory with 3 updates ([#239](https://github.com/nicocapalbo/dmbdb/issues/239)) ([1a37242](https://github.com/nicocapalbo/dmbdb/commit/1a37242caa68a7aef5628787453ed3d31da833ce))
* **repo:** add governance and security baseline ([8f95b7e](https://github.com/nicocapalbo/dmbdb/commit/8f95b7e14e0f25804ecdba6837d48d62f246d3b4))


### 🚀 CI/CD Pipeline

* stabilize pnpm setup and consolidate dependency updates ([c6623ec](https://github.com/nicocapalbo/dmbdb/commit/c6623ec6dbad08e1fc3573e77298aaa49641d52c))

## [1.68.0](https://github.com/nicocapalbo/dmbdb/compare/v1.67.0...v1.68.0) (2026-07-27)


### ✨ Features

* **startup:** display stack readiness and degraded state ([8c5b5ba](https://github.com/nicocapalbo/dmbdb/commit/8c5b5ba5972ecc880f32cec18389ea053a5f5977))

## [1.67.0](https://github.com/nicocapalbo/dmbdb/compare/v1.66.0...v1.67.0) (2026-07-27)


### ✨ Features

* **branding:** refresh DUMB identity and frontend documentation ([bf282e4](https://github.com/nicocapalbo/dmbdb/commit/bf282e424813611aa6cf94df5f46fb487d082215))


### 🤡 Other Changes

* **deps:** update Nuxt, Pinia, and frontend dependencies ([a8a492a](https://github.com/nicocapalbo/dmbdb/commit/a8a492a16e709f33dcb63336212c4e55e8bfa6dd))
* **seo:** define dashboard indexing policy and project metadata ([550cbaf](https://github.com/nicocapalbo/dmbdb/commit/550cbaf50efadcafc98223024a756e5c9700eeee))

## [1.66.0](https://github.com/nicocapalbo/dmbdb/compare/v1.65.2...v1.66.0) (2026-07-24)


### ✨ Features

* **ai:** add saved providers and lifecycle-aware model selection ([3ad7814](https://github.com/nicocapalbo/dmbdb/commit/3ad7814a772a88028c12c2c039159cb0c5cdeebc))
* **mediastorm:** show generated first-login password ([d5ce553](https://github.com/nicocapalbo/dmbdb/commit/d5ce553f495e5a57f9280931192ead1d741ceece))


### 🐛 Bug Fixes

* **config:** normalize service editor text before saving ([ca027a5](https://github.com/nicocapalbo/dmbdb/commit/ca027a52ec9bb95864847d3527b532aa4fa63d43))

## [1.65.2](https://github.com/nicocapalbo/dmbdb/compare/v1.65.1...v1.65.2) (2026-07-23)


### 🐛 Bug Fixes

* **service-page:** clarify update targets and stabilize log streaming ([3752df4](https://github.com/nicocapalbo/dmbdb/commit/3752df40bbcf489ecdc36dd8f61e38957b435a3e))

## [1.65.1](https://github.com/nicocapalbo/dmbdb/compare/v1.65.0...v1.65.1) (2026-07-23)


### 🐛 Bug Fixes

* **updates:** separate commit installation from latest override ([3b25cec](https://github.com/nicocapalbo/dmbdb/commit/3b25ceca8a169045e0e464c7c78492d6e8eb4b12))

## [1.65.0](https://github.com/nicocapalbo/dmbdb/compare/v1.64.0...v1.65.0) (2026-07-23)


### ✨ Features

* **services:** expose exact commit SHA pinning ([08d3306](https://github.com/nicocapalbo/dmbdb/commit/08d3306e9709b8c2e457cedb92738ae4e94b67c1))

## [1.64.0](https://github.com/nicocapalbo/dmbdb/compare/v1.63.1...v1.64.0) (2026-07-23)


### ✨ Features

* **ai:** add guided evidence-based diagnostic workflows ([040be05](https://github.com/nicocapalbo/dmbdb/commit/040be05c5ea1e3da2399188cf2f223bb7e18b698))
* **metrics:** add Plex cloud status views ([71298da](https://github.com/nicocapalbo/dmbdb/commit/71298dafdddd50d8f67086ac9497051831046ce2))


### 🐛 Bug Fixes

* **proxy:** isolate Plex iframe requests from shared UI cookies ([41bcbf0](https://github.com/nicocapalbo/dmbdb/commit/41bcbf076f0ad7ae06191c11ddd0c9c63c2385d8))

## [1.63.1](https://github.com/nicocapalbo/dmbdb/compare/v1.63.0...v1.63.1) (2026-07-22)


### 📖 Documentation

* complete service documentation mappings ([309249c](https://github.com/nicocapalbo/dmbdb/commit/309249c0578116ea6ec4af3ad379524c5cbe6683))

## [1.63.0](https://github.com/nicocapalbo/dmbdb/compare/v1.62.0...v1.63.0) (2026-07-21)


### ✨ Features

* **metrics:** add filesystem and network monitoring controls ([89da01c](https://github.com/nicocapalbo/dmbdb/commit/89da01c5efc9a740a336261caf43969312a3a566))
* **migrations:** generalize the PostgreSQL migration workflow ([c10582e](https://github.com/nicocapalbo/dmbdb/commit/c10582eaa2ce48064cc1110e3e15cb2dc645b616))

## [1.62.0](https://github.com/nicocapalbo/dmbdb/compare/v1.61.0...v1.62.0) (2026-07-20)


### ✨ Features

* **maintainerr:** support embedded UI and structured service logs ([1e4734f](https://github.com/nicocapalbo/dmbdb/commit/1e4734f7e805dcb20b0914be19817331f26d0430))
* **mediastorm:** add embedded UI and structured log support ([56dff3f](https://github.com/nicocapalbo/dmbdb/commit/56dff3f6876274f2d2e20f5e3ac6a93362a017b8))


### 🤡 Other Changes

* **deps:** update dependencies ([7d913a8](https://github.com/nicocapalbo/dmbdb/commit/7d913a8e3598c42603d34b8bfcc73da96813ccf3))

## [1.61.0](https://github.com/nicocapalbo/dmbdb/compare/v1.60.0...v1.61.0) (2026-07-18)


### ✨ Features

* **database-health:** expose provider-aware store telemetry ([c051485](https://github.com/nicocapalbo/dmbdb/commit/c051485f3527ec6969a4d53eec75ffef5064a7a1))
* **observability:** expose metrics storage and notification controls ([c60652b](https://github.com/nicocapalbo/dmbdb/commit/c60652b77ccd777016db1aa4aba9c2fe73e7f106))

## [1.60.0](https://github.com/nicocapalbo/dmbdb/compare/v1.59.0...v1.60.0) (2026-07-17)


### ✨ Features

* **metrics:** add database health controls and pressure reporting ([a7b7da6](https://github.com/nicocapalbo/dmbdb/commit/a7b7da6666bbcf941b04eb2bc596dfa8ed5724e8))
* **metrics:** expand database health UX and alerting ([e2b6e41](https://github.com/nicocapalbo/dmbdb/commit/e2b6e41878b7a593cb78d4bbc877f93794cca5d5))
* **metrics:** expose network storage scoring override ([30e2dd6](https://github.com/nicocapalbo/dmbdb/commit/30e2dd6187d00a5b6aa55e2902071ede7f427f03))

## [1.59.0](https://github.com/nicocapalbo/dmbdb/compare/v1.58.0...v1.59.0) (2026-07-16)


### ✨ Features

* **arr:** add guided PostgreSQL migration UI and fix Bazarr log parsing ([7f977a1](https://github.com/nicocapalbo/dmbdb/commit/7f977a131edc7341868295ecddb23292f78f391d))

## [1.58.0](https://github.com/nicocapalbo/dmbdb/compare/v1.57.2...v1.58.0) (2026-07-16)


### ✨ Features

* **proxy:** support embedded Bazarr UI ([85a74c2](https://github.com/nicocapalbo/dmbdb/commit/85a74c2367cb9a6cdbacce9b4eee1027a64530a6))

## [1.57.2](https://github.com/nicocapalbo/dmbdb/compare/v1.57.1...v1.57.2) (2026-07-14)


### 🛠️ Refactors

* remove plex_debrid references from onboarding and enums ([e1a58a0](https://github.com/nicocapalbo/dmbdb/commit/e1a58a0e70ad440cc396ae3f6ba6e7de28f6780c))

## [1.57.1](https://github.com/nicocapalbo/dmbdb/compare/v1.57.0...v1.57.1) (2026-07-13)


### 🤡 Other Changes

* **deps:** adopt Node 24 and refresh frontend dependencies ([3d4898a](https://github.com/nicocapalbo/dmbdb/commit/3d4898a7e560365078b1de656b83b21d05ddf82d))

## [1.57.0](https://github.com/nicocapalbo/dmbdb/compare/v1.56.0...v1.57.0) (2026-06-18)


### ✨ Features

* **ai:** add stack and service AI assist UI ([9c539f2](https://github.com/nicocapalbo/dmbdb/commit/9c539f2cd0cd628ed4f6ad7488b00294488da2a7))

## [1.56.0](https://github.com/nicocapalbo/dmbdb/compare/v1.55.0...v1.56.0) (2026-06-17)


### ✨ Features

* add appearance theme management with system preference support ([3de828e](https://github.com/nicocapalbo/dmbdb/commit/3de828e1c791b6769da0b1d570870c7a81854330))

## [1.55.0](https://github.com/nicocapalbo/dmbdb/compare/v1.54.1...v1.55.0) (2026-06-04)


### ✨ Features

* **onboarding:** add AltMount and NeutArr guided setup support ([2ea8cc6](https://github.com/nicocapalbo/dmbdb/commit/2ea8cc6c3b448ff7076607570657600789a30dfe))

## [1.54.1](https://github.com/nicocapalbo/dmbdb/compare/v1.54.0...v1.54.1) (2026-06-03)


### 🐛 Bug Fixes

* **proxy:** preserve embedded service API context ([520a230](https://github.com/nicocapalbo/dmbdb/commit/520a230ae0a74820f477a44d50cce593f945d84f))

## [1.54.0](https://github.com/nicocapalbo/dmbdb/compare/v1.53.0...v1.54.0) (2026-06-02)


### ✨ Features

* **proxy:** enhance navigation service handling and routing logic ([bf6fcc8](https://github.com/nicocapalbo/dmbdb/commit/bf6fcc8ea87fba181cc0bb9e2ca43ca6b40e69d9))


### 🐛 Bug Fixes

* **proxy:** add 'decypharr' to ROOT_API_SERVICES ([9476e66](https://github.com/nicocapalbo/dmbdb/commit/9476e667cc486303d330357252b7093706983ee3))
* **proxy:** add cookie management functions for UI service ([1318e0a](https://github.com/nicocapalbo/dmbdb/commit/1318e0a6d58c6a2c36d56fd9c0c2024b37ba66a3))


### 🤡 Other Changes

* **deps:** update dependencies ([6136d63](https://github.com/nicocapalbo/dmbdb/commit/6136d6362542c3e20a6b6198a7170265acf69396))

## [1.53.0](https://github.com/nicocapalbo/dmbdb/compare/v1.52.0...v1.53.0) (2026-05-29)


### ✨ Features

* **update-notices:** add UpdateNotice component and fetch update notices from API ([fedaa88](https://github.com/nicocapalbo/dmbdb/commit/fedaa8868af7bed050e171fd74cac1819bc60ab3))

## [1.52.0](https://github.com/nicocapalbo/dmbdb/compare/v1.51.1...v1.52.0) (2026-05-29)


### ✨ Features

* **onboarding:** enhance service options and add cloudflared support ([494f156](https://github.com/nicocapalbo/dmbdb/commit/494f1560fc7c1f86fc301affec21a988a1f28586))

## [1.51.1](https://github.com/nicocapalbo/dmbdb/compare/v1.51.0...v1.51.1) (2026-05-28)


### 🐛 Bug Fixes

* **embedded-ui:** keep service auth redirects in iframe ([3fb4bea](https://github.com/nicocapalbo/dmbdb/commit/3fb4bea565a71ddc3add0ef34d1c1218869f88cd))

## [1.51.0](https://github.com/nicocapalbo/dmbdb/compare/v1.50.3...v1.51.0) (2026-05-28)


### ✨ Features

* **embedded-ui:** support Pulsarr iframe routing ([afb0d93](https://github.com/nicocapalbo/dmbdb/commit/afb0d93f6bc93f941a4a778d798bffd0c8af9fd1))


### 🤡 Other Changes

* **deps:** update frontend dependencies ([afb0d93](https://github.com/nicocapalbo/dmbdb/commit/afb0d93f6bc93f941a4a778d798bffd0c8af9fd1))

## [1.50.3](https://github.com/nicocapalbo/dmbdb/compare/v1.50.2...v1.50.3) (2026-04-14)


### 🛠️ Refactors

* **onboarding:** simplify Decypharr options handling and remove beta feature ([5bf6ae2](https://github.com/nicocapalbo/dmbdb/commit/5bf6ae2e9f1f348a6000c76935296cb8f98d4425))

## [1.50.2](https://github.com/nicocapalbo/dmbdb/compare/v1.50.1...v1.50.2) (2026-04-14)


### 🤡 Other Changes

* **deps:** update dependencies ([ee0eaec](https://github.com/nicocapalbo/dmbdb/commit/ee0eaec58ba38c2de0d85601c668fe0985e0ff58))
* **devcontainer:** remove unused vue-cli feature ([2daa1a7](https://github.com/nicocapalbo/dmbdb/commit/2daa1a76f27ef62ba25083208d76b9d38ec68d5d))

## [1.50.1](https://github.com/nicocapalbo/dmbdb/compare/v1.50.0...v1.50.1) (2026-02-25)


### 🐛 Bug Fixes

* **onboarding:** Warn about Huntarr repo; adjust step index ([ab45a1b](https://github.com/nicocapalbo/dmbdb/commit/ab45a1ba1bb1ca244b513400035fdbdf050c1e1f))

## [1.50.0](https://github.com/nicocapalbo/dmbdb/compare/v1.49.1...v1.50.0) (2026-02-13)


### ✨ Features

* **dashboard:** Enables service reordering ([a9589f1](https://github.com/nicocapalbo/dmbdb/commit/a9589f1810db160b8e395b65219156262bb95650))


### 🐛 Bug Fixes

* **metrics:** Improves metrics connection handling ([be7fcc4](https://github.com/nicocapalbo/dmbdb/commit/be7fcc4789c46091b92ebe2a9188bef18ac43b9d))
* **ServiceCard:** Improves Service Card layout ([97ef9ba](https://github.com/nicocapalbo/dmbdb/commit/97ef9ba9ac10d9ff67822ec4e46664292e13b43d))
* **status:** Improves status websocket reliability ([5ba3534](https://github.com/nicocapalbo/dmbdb/commit/5ba353459473060a4e5e4ee1f0a4de2713f88663))

## [1.49.1](https://github.com/nicocapalbo/dmbdb/compare/v1.49.0...v1.49.1) (2026-02-13)


### 🐛 Bug Fixes

* adds profilarr to combined core services ([3f61696](https://github.com/nicocapalbo/dmbdb/commit/3f61696cabd4e2201fb987893b820050694779fe))

## [1.49.0](https://github.com/nicocapalbo/dmbdb/compare/v1.48.0...v1.49.0) (2026-02-12)


### ✨ Features

* **ui:** Adds geek mode for advanced metrics ([399c8dd](https://github.com/nicocapalbo/dmbdb/commit/399c8ddd2158cf8785e80b393aa86ff4201af5fe))

## [1.48.0](https://github.com/nicocapalbo/dmbdb/compare/v1.47.0...v1.48.0) (2026-02-12)


### ✨ Features

* **service:** adds geek mode and dependency graph enhancements ([b971690](https://github.com/nicocapalbo/dmbdb/commit/b971690976eafb5285504783f80945365650446d))


### 🐛 Bug Fixes

* **websocket:** Improves websocket reconnection logic ([e0dc00d](https://github.com/nicocapalbo/dmbdb/commit/e0dc00d90e8b37f9899d3a8b5444623720ec1b41))


### 🛠️ Refactors

* **sidebar tools:** removes `toolsOpen` property from saved views. ([936bc3f](https://github.com/nicocapalbo/dmbdb/commit/936bc3fc3d6b021ede6ec62bd5c87ff39f7c3046))

## [1.47.0](https://github.com/nicocapalbo/dmbdb/compare/v1.46.0...v1.47.0) (2026-02-11)


### ✨ Features

* **config editor:** implements config diff preview ([91958b4](https://github.com/nicocapalbo/dmbdb/commit/91958b4308bbdcb735d2f0b80abbaf745cbcb1b8))
* **docs:** adds documentation links to service page ([d206b20](https://github.com/nicocapalbo/dmbdb/commit/d206b207aba330062fbc709d36e6156d385ad3cb))
* **onboarding:** Adds preflight checks ([dd8aabf](https://github.com/nicocapalbo/dmbdb/commit/dd8aabf6d4fb50596ad4dff5df5c52858f89eb2a))
* **services:** implements service dependency graph ([1a0724c](https://github.com/nicocapalbo/dmbdb/commit/1a0724c73c31a09d501f14307a70e5aeefdcb624))
* **sidebar:** enhances sidebar with preferences ([81fddf5](https://github.com/nicocapalbo/dmbdb/commit/81fddf51e6165c21a8ec6030bc44fe09e45f7f22))
* **symlink:** adds job center and history ([96600da](https://github.com/nicocapalbo/dmbdb/commit/96600dac0c130975328d957879aef8708b1007bc))
* **symlinks:** adds symlink manifest compare feature ([2759f1b](https://github.com/nicocapalbo/dmbdb/commit/2759f1b9768ec75c1e241024e3a5840d65561f19))
* **ui:** Improves panel presentation as modal ([a8fa117](https://github.com/nicocapalbo/dmbdb/commit/a8fa11711448510493653f52e41bfb305297ea8c))

## [1.46.0](https://github.com/nicocapalbo/dmbdb/compare/v1.45.0...v1.46.0) (2026-02-10)


### ✨ Features

* **symlinks:** adds async symlink repair functionality ([1301d8f](https://github.com/nicocapalbo/dmbdb/commit/1301d8f4552aaab5fd6b8d310981a8f41db3e3fd))

## [1.45.0](https://github.com/nicocapalbo/dmbdb/compare/v1.44.0...v1.45.0) (2026-02-10)


### ✨ Features

* **symlinks:** Enhances symlink repair and snapshot features ([79bfd90](https://github.com/nicocapalbo/dmbdb/commit/79bfd90ad732882ee242a5d331ce931e65a346c2))

## [1.44.0](https://github.com/nicocapalbo/dmbdb/compare/v1.43.0...v1.44.0) (2026-02-09)


### ✨ Features

* **symlinks:** adds symlink management to service page ([2ba7f01](https://github.com/nicocapalbo/dmbdb/commit/2ba7f01cfa4940863f81d17bc8edb0fcfa69644d))

## [1.43.0](https://github.com/nicocapalbo/dmbdb/compare/v1.42.0...v1.43.0) (2026-02-09)


### ✨ Features

* **auto-update:** add support for configurable auto-update start time and backend capability detection ([9a70536](https://github.com/nicocapalbo/dmbdb/commit/9a705369b4943f549e62a854884cc9242370c9bc))


### 🐛 Bug Fixes

* **embedded ui:** Improves UI service routing and cookie handling ([4c853b2](https://github.com/nicocapalbo/dmbdb/commit/4c853b2731f6ed2f99dda53796d0971c79c0cbfa))
* **onboarding:** align debrid service entry with core entry in store sync ([3d10f2a](https://github.com/nicocapalbo/dmbdb/commit/3d10f2a1727e3e0aad1b27b0a5e48a4b261e76ee))

## [1.42.0](https://github.com/nicocapalbo/dmbdb/compare/v1.41.0...v1.42.0) (2026-02-06)


### ✨ Features

* **onboarding:** Introduces beta branch selection for Decypharr ([c22298c](https://github.com/nicocapalbo/dmbdb/commit/c22298c027eac0411145a6723629f0cb94226ca3))

## [1.41.0](https://github.com/nicocapalbo/dmbdb/compare/v1.40.1...v1.41.0) (2026-02-05)


### ✨ Features

* **guided:** add support for Profilarr in guided selection ([2c4fe31](https://github.com/nicocapalbo/dmbdb/commit/2c4fe31bd0e7f6f8d4b805d81f72a35a5a87805a))


### 🤡 Other Changes

* **deps:** upgrade vue-router to v5 ([ea03f46](https://github.com/nicocapalbo/dmbdb/commit/ea03f468ec2744c9fdcbc6e1e22c7c9f12b353df))

## [1.40.1](https://github.com/nicocapalbo/dmbdb/compare/v1.40.0...v1.40.1) (2026-02-02)


### 🐛 Bug Fixes

* **settings:** correct version string formatting by using regex ([811ed90](https://github.com/nicocapalbo/dmbdb/commit/811ed900519d0fabc672601c51bd864633c0386d))


### 🤡 Other Changes

* **deps:** Updates dependencies ([d9e6f20](https://github.com/nicocapalbo/dmbdb/commit/d9e6f20df50328e94d084ac744bb8850d474c320))

## [1.40.0](https://github.com/nicocapalbo/dmbdb/compare/v1.39.0...v1.40.0) (2026-01-30)


### ✨ Features

* **seerr_sync:** adds Seerr sync endpoint testing ([d3e0208](https://github.com/nicocapalbo/dmbdb/commit/d3e02085bbc74ab8be5f0482c1b1e336612cda63))

## [1.39.0](https://github.com/nicocapalbo/dmbdb/compare/v1.38.0...v1.39.0) (2026-01-29)


### ✨ Features

* **serr_sync:** adds Seerr sync configuration ([828bfbe](https://github.com/nicocapalbo/dmbdb/commit/828bfbe698ecaf25fa51c0f24909475cb07a3195))

## [1.38.0](https://github.com/nicocapalbo/dmbdb/compare/v1.37.0...v1.38.0) (2026-01-28)


### ✨ Features

* **service:** adds service update functionality ([06ede4b](https://github.com/nicocapalbo/dmbdb/commit/06ede4bc050d009225913e4156b15641e5a6ce8c))

## [1.37.0](https://github.com/nicocapalbo/dmbdb/compare/v1.36.0...v1.37.0) (2026-01-27)


### ✨ Features

* **onboarding:** Adds guided setup for core services ([be54303](https://github.com/nicocapalbo/dmbdb/commit/be54303d766b63d61af0f966cd4b0e938db030e0))


### 🐛 Bug Fixes

* **onboarding:** gate guided setup logic for non-dumb projects ([4d4c521](https://github.com/nicocapalbo/dmbdb/commit/4d4c521281665192b2ef446e80ce302eee23cd3d))


### 🤡 Other Changes

* **dep:** updates dependencies to their latest versions. ([430864c](https://github.com/nicocapalbo/dmbdb/commit/430864ce2b03e4c86b68c2759666d5363f5e719d))

## [1.36.0](https://github.com/nicocapalbo/dmbdb/compare/v1.35.0...v1.36.0) (2026-01-26)


### ✨ Features

* **onboarding:** add support for 'huntarr' in combined core service options and enhance log level selection ([ba74ae4](https://github.com/nicocapalbo/dmbdb/commit/ba74ae41b6aab3ad2a80193ef43561ff0b80440b))

## [1.35.0](https://github.com/nicocapalbo/dmbdb/compare/v1.34.0...v1.35.0) (2026-01-23)


### ✨ Features

* **onboarding:** add support for combined core service options and enhance service filtering logic ([bf781b1](https://github.com/nicocapalbo/dmbdb/commit/bf781b1502bee642150ecef62aa2e89441adbed6))

## [1.34.0](https://github.com/nicocapalbo/dmbdb/compare/v1.33.0...v1.34.0) (2026-01-22)


### ✨ Features

* **onboarding:** add support for embedded service iFrames and enhance service loading logic ([25d704b](https://github.com/nicocapalbo/dmbdb/commit/25d704bcd0c8c542504f13de951ae5fbb863fa5b))
* **processes:** enhance service sorting and normalization logic ([03f98d4](https://github.com/nicocapalbo/dmbdb/commit/03f98d4118c812ecc3e5ac4f17eba0e852f4fdd5))

## [1.33.0](https://github.com/nicocapalbo/dmbdb/compare/v1.32.0...v1.33.0) (2026-01-21)


### ✨ Features

* **settings:** add token controls, docs links, and visibility toggles ([7e77088](https://github.com/nicocapalbo/dmbdb/commit/7e7708833e5cf88e08ce4901c8771154d980e2a8))


### 🐛 Bug Fixes

* **proxy:** add ARR service handling for HTML navigation and inject router fix script ([5141ff7](https://github.com/nicocapalbo/dmbdb/commit/5141ff726c2302b906d9eba7f9f17f574de12c4b))
* **proxy:** enhance service name handling for API and UI services for arr paths ([d6ba6f7](https://github.com/nicocapalbo/dmbdb/commit/d6ba6f75ae50ffa204924f058408c90bc06d1dc4))
* **ui:** add normalization for service name in UI direct URL - scalar api ([0e4f5e1](https://github.com/nicocapalbo/dmbdb/commit/0e4f5e19a4d60966d385b8479e0a332ba4c9c09a))

## [1.32.0](https://github.com/nicocapalbo/dmbdb/compare/v1.31.0...v1.32.0) (2026-01-20)


### ✨ Features

* **logs:** add Huntarr log parsing and improve logsParser structure ([78ba83c](https://github.com/nicocapalbo/dmbdb/commit/78ba83cdbe8c8168babe9432ed28572c6382abef))
* **proxy:** add support for Huntarr stats loader in embedded UI ([0517559](https://github.com/nicocapalbo/dmbdb/commit/0517559a6cb94e531a9049f9d1e365b3df9ac19a))
* **ui:** add direct link to embedded UI for local access and enhance port handling ([d19fbfb](https://github.com/nicocapalbo/dmbdb/commit/d19fbfbde70caa7087da637b82b90a21ae1ae16b))


### 🐛 Bug Fixes

* **proxy:** enhance main app context detection and navigation handling for UI service cookies ([53a5889](https://github.com/nicocapalbo/dmbdb/commit/53a5889b297c69902c66c16cd35efbf250a33e0d))

## [1.31.0](https://github.com/nicocapalbo/dmbdb/compare/v1.30.0...v1.31.0) (2026-01-19)


### ✨ Features

* **proxy, websocket:** enhance handling for NzbDAV service and improve base tag injection for React SPAs ([792df6e](https://github.com/nicocapalbo/dmbdb/commit/792df6e2dcc5059e18af498f610d183a0474e216))
* **proxy:** add support for services with absolute /static/ paths in base tag injection ([99ec58c](https://github.com/nicocapalbo/dmbdb/commit/99ec58ceb8c5a2c7268a0ae2a3dac3fd2f4b6d8b))


### 🤡 Other Changes

* **deps:** update dependencies ([0e6ede9](https://github.com/nicocapalbo/dmbdb/commit/0e6ede98831b2cc3cceeb9a92fa5d724b34ebdcd))

## [1.30.0](https://github.com/nicocapalbo/dmbdb/compare/v1.29.0...v1.30.0) (2026-01-13)


### ✨ Features

* **onboarding:** add Rclone dependency handling and reset onboarding state ([4edbafc](https://github.com/nicocapalbo/dmbdb/commit/4edbafceca37e4abf98cf6ed7bd93cda961da019))
* **proxy:** enhance routing for Riven frontend and fix SvelteKit path issues ([f00af43](https://github.com/nicocapalbo/dmbdb/commit/f00af43d18aaa0e66977de633c1203557923fe3d))


### 🐛 Bug Fixes

* **proxy:** enhance request handling for SPA services and improve header management - partial fix for NzbDAV Embedded UI ([9acc47d](https://github.com/nicocapalbo/dmbdb/commit/9acc47d4781e5008aaa64f70deaa7d9c5a84a827))

## [1.29.0](https://github.com/nicocapalbo/dmbdb/compare/v1.28.0...v1.29.0) (2026-01-12)


### ✨ Features

* **auth:** implement authentication system with login, setup, and token management ([b34580b](https://github.com/nicocapalbo/dmbdb/commit/b34580ba70d794d47d7330198fb6eb63f0ba4c30))


### 🐛 Bug Fixes

* **proxy:** clear UI service cookie in main app context to prevent routing issues ([103a31a](https://github.com/nicocapalbo/dmbdb/commit/103a31af44faf45df74ec1046df1aa85f17267f0))
* **proxy:** improve API routing logic to prioritize session cache over cookies - fix for arr /api route - maybe... ([cc4b12e](https://github.com/nicocapalbo/dmbdb/commit/cc4b12eaa6f8905270e67cbff6b7bf944971875a))
* **proxy:** update cookie path to ensure it is sent with all requests for improved API routing ([e7121dc](https://github.com/nicocapalbo/dmbdb/commit/e7121dc74bb3501c4fec098a2aa1a63a6c048dab))

## [1.28.0](https://github.com/nicocapalbo/dmbdb/compare/v1.27.0...v1.28.0) (2026-01-09)


### ✨ Features

* **ui:** implement customizable log timestamp format and related UI controls ([84ca4f4](https://github.com/nicocapalbo/dmbdb/commit/84ca4f42e93bc84e05a8d2a8138f3ad2fdd0c408)), closes [#51](https://github.com/nicocapalbo/dmbdb/issues/51)

## [1.27.0](https://github.com/nicocapalbo/dmbdb/compare/v1.26.2...v1.27.0) (2026-01-09)


### ✨ Features

* **config:** implement auto-restart policy management in config store ([a93ffec](https://github.com/nicocapalbo/dmbdb/commit/a93ffecf423fd024e48280d37b696e0620fe28f4))
* **service:** enhance service log handling and normalization ([a93ffec](https://github.com/nicocapalbo/dmbdb/commit/a93ffecf423fd024e48280d37b696e0620fe28f4))
* **tabs:** implement default tab preference management and UI controls ([6e197e3](https://github.com/nicocapalbo/dmbdb/commit/6e197e3f7cd1b29c472e67f6aa74961ee2130477))


### 🐛 Bug Fixes

* **proxy:** enhance HTTPS handling for Tautulli redirects and add X-Forwarded-Ssl header ([e182c5e](https://github.com/nicocapalbo/dmbdb/commit/e182c5e2936623d8928f428d18505aae73bac0e6))
* **proxy:** restrict UI cookie path to /ui/ to prevent interference with other pages ([c954022](https://github.com/nicocapalbo/dmbdb/commit/c9540226056fc9360507b33ae1caf5e4f179a0bd))


### 🛠️ Refactors

* **proxy:** normalize service names for improved type mapping ([a93ffec](https://github.com/nicocapalbo/dmbdb/commit/a93ffecf423fd024e48280d37b696e0620fe28f4))
* **websocket:** standardize service name normalization in WebSocket plugin ([a93ffec](https://github.com/nicocapalbo/dmbdb/commit/a93ffecf423fd024e48280d37b696e0620fe28f4))

## [1.26.2](https://github.com/nicocapalbo/dmbdb/compare/v1.26.1...v1.26.2) (2026-01-08)


### 🐛 Bug Fixes

* **proxy, websocket:** enhance service name normalization by replacing forward slashes with underscores ([a692aad](https://github.com/nicocapalbo/dmbdb/commit/a692aad2fd9959fbbf29184452f1e9c54744c013))

## [1.26.1](https://github.com/nicocapalbo/dmbdb/compare/v1.26.0...v1.26.1) (2026-01-08)


### 🐛 Bug Fixes

* **proxy, websocket:** enhance service type handling and URL normalization ([f22e35b](https://github.com/nicocapalbo/dmbdb/commit/f22e35bf0de6dfc664e5ca9d9d156707829dc870))

## [1.26.0](https://github.com/nicocapalbo/dmbdb/compare/v1.25.2...v1.26.0) (2026-01-08)


### ✨ Features

* **logs:** add Plex DBRepair logs handling and UI integration ([6b14332](https://github.com/nicocapalbo/dmbdb/commit/6b143329cc8bde027d2586e797c35f7594297dd8))
* **split-view:** Add split view functionality to dashboard layout with resizable panels ([a51194f](https://github.com/nicocapalbo/dmbdb/commit/a51194f084910c7d5403cde6e303a06fa821702e))
* **traefik:** Add Traefik logs parsing and access logs support with dedicated tab ([a51194f](https://github.com/nicocapalbo/dmbdb/commit/a51194f084910c7d5403cde6e303a06fa821702e)), closes [#74](https://github.com/nicocapalbo/dmbdb/issues/74)
* **ui-embed:** Add embedded service UI tab with support for services like Zilean and Plex ([a51194f](https://github.com/nicocapalbo/dmbdb/commit/a51194f084910c7d5403cde6e303a06fa821702e))


### 🤡 Other Changes

* **gitignore:** Add .vscode to ignored files ([a51194f](https://github.com/nicocapalbo/dmbdb/commit/a51194f084910c7d5403cde6e303a06fa821702e))

## [1.25.2](https://github.com/nicocapalbo/dmbdb/compare/v1.25.1...v1.25.2) (2026-01-05)


### 🐛 Bug Fixes

* **auto-restart:** implement auto-restart policy handling and display logic ([4b4c912](https://github.com/nicocapalbo/dmbdb/commit/4b4c9120917d3859945f3b1a36e6ca9bbfb6f706))

## [1.25.1](https://github.com/nicocapalbo/dmbdb/compare/v1.25.0...v1.25.1) (2026-01-04)


### 🐛 Bug Fixes

* **auto-restart:** implement detection for auto-restart support and update UI accordingly ([9354968](https://github.com/nicocapalbo/dmbdb/commit/93549685ddab8858141ead292bbeeba5457346bf))

## [1.25.0](https://github.com/nicocapalbo/dmbdb/compare/v1.24.0...v1.25.0) (2026-01-04)


### ✨ Features

* **restart:** add restart information extraction and display in service components ([dd1245f](https://github.com/nicocapalbo/dmbdb/commit/dd1245f852a375315198201ec6e1b45bf40c284e))

## [1.24.0](https://github.com/nicocapalbo/dmbdb/compare/v1.23.0...v1.24.0) (2026-01-03)


### ✨ Features

* **onboarding:** add support for optional services and capabilities loading ([7f75f37](https://github.com/nicocapalbo/dmbdb/commit/7f75f370f8d423167cf64ba6e1460b2f516c95bc))
* **onboarding:** enhance service selection guidance and optional service handling ([1a6769b](https://github.com/nicocapalbo/dmbdb/commit/1a6769b40787604f9baf20562012045088c9829b))

## [1.23.0](https://github.com/nicocapalbo/dmbdb/compare/v1.22.0...v1.23.0) (2026-01-03)


### ✨ Features

* **metrics:** adds metrics settings and persistence ([5a6396d](https://github.com/nicocapalbo/dmbdb/commit/5a6396dc74429ddb91c4ea23e044cb0c1fc0a35d))

## [1.22.0](https://github.com/nicocapalbo/dmbdb/compare/v1.21.0...v1.22.0) (2026-01-02)


### ✨ Features

* **metrics:** add history tuning and bootstrap handling in metrics store ([12d45f8](https://github.com/nicocapalbo/dmbdb/commit/12d45f8c642ab3f691979536bc8cb03b39dcdcb9))

## [1.21.0](https://github.com/nicocapalbo/dmbdb/compare/v1.20.1...v1.21.0) (2026-01-01)


### ✨ Features

* **status:** implement WebSocket connection for real-time service status updates ([1398a62](https://github.com/nicocapalbo/dmbdb/commit/1398a622823ca1aa047369c42d47a2da3399c930))

## [1.20.1](https://github.com/nicocapalbo/dmbdb/compare/v1.20.0...v1.20.1) (2026-01-01)


### 🐛 Bug Fixes

* **layouts:** adjust overflow properties for better responsiveness ([c495592](https://github.com/nicocapalbo/dmbdb/commit/c49559264279b3525cddd18b292d6f7cb004cb80))
* **pages:** refine settings layout for better alignment and spacing ([c495592](https://github.com/nicocapalbo/dmbdb/commit/c49559264279b3525cddd18b292d6f7cb004cb80))
* **pages:** remove unnecessary overflow-x-hidden for improved layout ([c495592](https://github.com/nicocapalbo/dmbdb/commit/c49559264279b3525cddd18b292d6f7cb004cb80))
* **pages:** update layout for logs tab to enhance usability ([c495592](https://github.com/nicocapalbo/dmbdb/commit/c49559264279b3525cddd18b292d6f7cb004cb80))

## [1.20.0](https://github.com/nicocapalbo/dmbdb/compare/v1.19.0...v1.20.0) (2026-01-01)


### ✨ Features

* **metrics:** enhance metrics handling with reconnect logic and history caching ([6eae160](https://github.com/nicocapalbo/dmbdb/commit/6eae160a3ef13ef539a35df3ad3a1c9ca73eafc0))

## [1.19.0](https://github.com/nicocapalbo/dmbdb/compare/v1.18.0...v1.19.0) (2025-12-31)


### ✨ Features

* **logs:** add log size display and formatting function ([339fc3e](https://github.com/nicocapalbo/dmbdb/commit/339fc3e8ba44793e72facf53a29f61c691c7e235))

## [1.18.0](https://github.com/nicocapalbo/dmbdb/compare/v1.17.0...v1.18.0) (2025-12-31)


### ✨ Features

* **metrics:** Add system metrics display and alerting ([e8bbe5e](https://github.com/nicocapalbo/dmbdb/commit/e8bbe5e8fa98dd67e08505a24fc81734c235eb09))


### 🐛 Bug Fixes

* **ServiceTypeLP:** Parse logs for arr and zilean services ([e8bbe5e](https://github.com/nicocapalbo/dmbdb/commit/e8bbe5e8fa98dd67e08505a24fc81734c235eb09))

## [1.17.0](https://github.com/nicocapalbo/dmbdb/compare/v1.16.0...v1.17.0) (2025-12-31)


### ✨ Features

* **metrics:** Adds metrics page toggle button ([9060acd](https://github.com/nicocapalbo/dmbdb/commit/9060acd2ae65861fa067bc949b6978b14b75093b))


### 🤡 Other Changes

* **deps:** update dependencies and checkout action ([080829d](https://github.com/nicocapalbo/dmbdb/commit/080829d111de6a459b6f55ee854583f282ca6fb9))

## [1.16.0](https://github.com/nicocapalbo/dmbdb/compare/v1.15.0...v1.16.0) (2025-08-27)


### ✨ Features

* **service:** enhance service config management ([666db78](https://github.com/nicocapalbo/dmbdb/commit/666db7802798a5a992f2632ea21caec10abb8599))


### 🐛 Bug Fixes

* **onboarding:** re-add computed rivenOriginExample ([ea3784b](https://github.com/nicocapalbo/dmbdb/commit/ea3784bdd876767cba38f8259d723a673eea2aad))
* **service:** fix legacy backend service logs ([d8cb80a](https://github.com/nicocapalbo/dmbdb/commit/d8cb80a87363d512fd750ed7af3b9990292a2e9a))

## [1.15.0](https://github.com/nicocapalbo/dmbdb/compare/v1.14.0...v1.15.0) (2025-08-14)


### ✨ Features

* **onboarding:** add Terms of Service notices for Emby and Plex services ([2969e45](https://github.com/nicocapalbo/dmbdb/commit/2969e45506c41fc40e88f54c680a699d7c1db098))
* **onboarding:** enable multi-instance core services ([d424449](https://github.com/nicocapalbo/dmbdb/commit/d42444934c69f454d97ff82c0d7bca53fac49e26))
* **rtl:** add filter for disabled services in rtl service list filter ([b1df864](https://github.com/nicocapalbo/dmbdb/commit/b1df8646fa211d02601433e8e1665a01af2e05e3)), closes [#73](https://github.com/nicocapalbo/dmbdb/issues/73)
* **settings:** adds service sponsorship links ([d1c2cfc](https://github.com/nicocapalbo/dmbdb/commit/d1c2cfc611733f3f9602a21f5a1a14bce3e88387))


### 🛠️ Build System

* **deps:** update dependencies ([e665b21](https://github.com/nicocapalbo/dmbdb/commit/e665b210a37afae1a760759da5200ab15c6919b2))

## [1.14.0](https://github.com/nicocapalbo/dmbdb/compare/v1.13.1...v1.14.0) (2025-07-23)


### ✨ Features

* **onboarding:** implement multi-step onboarding with core and optional service configuration ([c322b04](https://github.com/nicocapalbo/dmbdb/commit/c322b04165f10df23fd569cf4b9a11df5055569c))
* **ui:** improve log handling and UI enhancements ([c322b04](https://github.com/nicocapalbo/dmbdb/commit/c322b04165f10df23fd569cf4b9a11df5055569c))


### 🤡 Other Changes

* **deps:** update frontend dependencies ([c322b04](https://github.com/nicocapalbo/dmbdb/commit/c322b04165f10df23fd569cf4b9a11df5055569c))

## [1.13.1](https://github.com/nicocapalbo/dmbdb/compare/v1.13.0...v1.13.1) (2025-07-12)


### 🐛 Bug Fixes

* correct implementation of sideBar toggle ([b2cc7a4](https://github.com/nicocapalbo/dmbdb/commit/b2cc7a4b0cd15a75ddb850ba7ce82112308e836f))
* services and rtl messages weren't filtering correctly ([7b4ade0](https://github.com/nicocapalbo/dmbdb/commit/7b4ade0e71b7d2fc0b028ebfdea0109280e4ee3e))


### 🎨 Styles

* UI improvements mainly for mobile ([a8eb6de](https://github.com/nicocapalbo/dmbdb/commit/a8eb6de6b0270fe49cb634217d6495c6a8804785))

## [1.13.0](https://github.com/nicocapalbo/dmbdb/compare/v1.12.0...v1.13.0) (2025-06-30)


### ✨ Features

* Updates project name dynamically ([50e41d2](https://github.com/nicocapalbo/dmbdb/commit/50e41d2b9e25532701c06c68fc7e388849c9d678)), closes [#55](https://github.com/nicocapalbo/dmbdb/issues/55)


### 🐛 Bug Fixes

* Removes the VersionBox component ([772e6a3](https://github.com/nicocapalbo/dmbdb/commit/772e6a3f829a5ae62d41984c9ee969aa8f3c57f6)), closes [#54](https://github.com/nicocapalbo/dmbdb/issues/54)

## [1.12.0](https://github.com/nicocapalbo/dmbdb/compare/v1.11.0...v1.12.0) (2025-06-26)


### ✨ Features

* **apiURL:** adds support for DUMB_API_URL ([ba9a230](https://github.com/nicocapalbo/dmbdb/commit/ba9a23090c9a7320acf1e583ae53f09020528046))
* **logs:** Add Plex and Decypharr log parsing ([ba9a230](https://github.com/nicocapalbo/dmbdb/commit/ba9a23090c9a7320acf1e583ae53f09020528046))


### 🐛 Bug Fixes

* **dumb:** add temp fix for DUMB ([828dc3b](https://github.com/nicocapalbo/dmbdb/commit/828dc3bc775f4370f8b0692cc9f54526537baf0c))


### 🤡 Other Changes

* **deps:** updates dependencies ([ba9a230](https://github.com/nicocapalbo/dmbdb/commit/ba9a23090c9a7320acf1e583ae53f09020528046))

## [1.11.0](https://github.com/nicocapalbo/dmbdb/compare/v1.10.1...v1.11.0) (2025-05-20)


### ✨ Features

* add new parser for DMB logs ([70d114c](https://github.com/nicocapalbo/dmbdb/commit/70d114ca8677049970eec8312d0ee3cc8fa5016f))
* enhance log parsing and display ([da86627](https://github.com/nicocapalbo/dmbdb/commit/da8662751885e3a3823569a11aaa9c199cbf265a))
* installed toast notifications ([e4a3993](https://github.com/nicocapalbo/dmbdb/commit/e4a399343985c0044cfe838738cce97ae6947623))
* **services:** add service control buttons and status fetching ([c616adc](https://github.com/nicocapalbo/dmbdb/commit/c616adcf7834a9a7ece98359c2eb8ae538006141))


### 🐛 Bug Fixes

* filter service logs fix ([80ec97a](https://github.com/nicocapalbo/dmbdb/commit/80ec97a193edeca1166df0c3da8073f5237c4793))
* fix css in servicePage and RTL page ([fb91654](https://github.com/nicocapalbo/dmbdb/commit/fb9165457c9dfbd8429f4a684aa4fe898b737577))
* fix css in servicePage and RTL page ([f19dd53](https://github.com/nicocapalbo/dmbdb/commit/f19dd53fe805467071458f930c2d5d0a1ba02ff2))
* improve log message formatting with whitespace wrapping ([42eaef0](https://github.com/nicocapalbo/dmbdb/commit/42eaef0e55434b9e2efc826882be3a1180469fc2))
* **rtl:** ensure logs scroll to bottom on addition ([c616adc](https://github.com/nicocapalbo/dmbdb/commit/c616adcf7834a9a7ece98359c2eb8ae538006141))


### 🤡 Other Changes

* refactored -&gt; performServiceAction methods + serviceCard usage; updateServiceConfig methods ([40bd5af](https://github.com/nicocapalbo/dmbdb/commit/40bd5af82bd4c56dd249b4364e7ab89c03ef4fe8))
* removed console.logs ([71ebb0c](https://github.com/nicocapalbo/dmbdb/commit/71ebb0ca2f0e4075823f93e1c12fc9cb52976bd2))
* removed redundant methods + UI tweaks ([b8cc9cc](https://github.com/nicocapalbo/dmbdb/commit/b8cc9ccb76bc18e79d11ae365300123457b2b4ec))


### 🛠️ Refactors

* **services:** clean up unused code ([c616adc](https://github.com/nicocapalbo/dmbdb/commit/c616adcf7834a9a7ece98359c2eb8ae538006141))

## [1.10.1](https://github.com/nicocapalbo/dmbdb/compare/v1.10.0...v1.10.1) (2025-05-08)


### 🤡 Other Changes

* updated repo link to repo_url in settings page ([4c4ce93](https://github.com/nicocapalbo/dmbdb/commit/4c4ce93f0a387dd63f329eb29e913a748c650dd2))
* updated repo link to repo_url in settings page ([4e07a2e](https://github.com/nicocapalbo/dmbdb/commit/4e07a2e3f658a6df9f5796c5ac729a05021c09ea))

## [1.10.0](https://github.com/nicocapalbo/dmbdb/compare/v1.9.0...v1.10.0) (2025-05-04)


### ✨ Features

* dynamic display of services in Settings page ([6d8e119](https://github.com/nicocapalbo/dmbdb/commit/6d8e11948ab02ef60dbba8852d06cf5d2505f291))
* homepage rework ([e5dc755](https://github.com/nicocapalbo/dmbdb/commit/e5dc75571c487d39ddd9abf0d77f6e1820e77c7e))

## [1.9.0](https://github.com/nicocapalbo/dmbdb/compare/v1.8.1...v1.9.0) (2025-04-29)


### ✨ Features

* scrollToBottom button for serviceID logs ([0cb6317](https://github.com/nicocapalbo/dmbdb/commit/0cb6317c0e07aff096a22deea15087f64d9d69e9))


### 🐛 Bug Fixes

* download RTL logs function ([669123a](https://github.com/nicocapalbo/dmbdb/commit/669123a21086eb7ed947c49f610d0925fe9c225b))

## [1.8.1](https://github.com/nicocapalbo/dmbdb/compare/v1.8.0...v1.8.1) (2025-04-14)


### 🐛 Bug Fixes

* SelectComponent.vue style fix ([3033228](https://github.com/nicocapalbo/dmbdb/commit/303322829e6848ee0482c081ea632b51609405da))
* SelectComponent.vue style fix ([eedbffe](https://github.com/nicocapalbo/dmbdb/commit/eedbffed3e35cea2f5621e22c8862e31b5af6d6a))

## [1.8.0](https://github.com/nicocapalbo/dmbdb/compare/v1.7.2...v1.8.0) (2025-04-14)


### ✨ Features

* added versions to processes in settings page ([b701b71](https://github.com/nicocapalbo/dmbdb/commit/b701b717f1de47785240bbe16c2f529b18343570))
* code cleanup, move endpoint call ([209896a](https://github.com/nicocapalbo/dmbdb/commit/209896a5cb8796c9ae18ae5dc58642fecca0d86b))
* enhance Discord announcement with role mention ([9c35d6a](https://github.com/nicocapalbo/dmbdb/commit/9c35d6a6f2db0fca35faf584711f85f656b15236))
* install pinia ([0994f10](https://github.com/nicocapalbo/dmbdb/commit/0994f10948ea18bd331279c6244f97eb504e46b4))
* move processGetter ([4990b57](https://github.com/nicocapalbo/dmbdb/commit/4990b57be5f30be8aa7f5262ed3ca26d414f4b49))
* new components, code deduplication and cleanup; refactors WIP ([b728c2e](https://github.com/nicocapalbo/dmbdb/commit/b728c2e372870c18d8b2c15463544f0dbb9ee45b))
* process Store ([3f17251](https://github.com/nicocapalbo/dmbdb/commit/3f172514ec306a6877b0598bb7e08207a00338dc))
* RTL rework - filters + scrollToBottom btn ([7cb0b1a](https://github.com/nicocapalbo/dmbdb/commit/7cb0b1a833bd2b74702e16d87f096e36c4206ddb))
* RTL rework - filters + scrollToBottom btn ([42ff296](https://github.com/nicocapalbo/dmbdb/commit/42ff296232f0c92a930ddd8d6211e7c26b909789))
* RTL rework - log table ([95ac44c](https://github.com/nicocapalbo/dmbdb/commit/95ac44c3bb4561c707b9b187a427171e9abcda5e))
* RTL rework - WIP + log-parse helper ([38c2537](https://github.com/nicocapalbo/dmbdb/commit/38c2537170fcdd6c8f7a71e3957989a197383d59))
* services refactor; useService + services repositories ([abd2074](https://github.com/nicocapalbo/dmbdb/commit/abd2074d799909026c437932ad3b33c3bb9659eb))
* settings page + tweaks ([3141d25](https://github.com/nicocapalbo/dmbdb/commit/3141d250af8cab923df622c8aac5d92b983021c5))


### 🐛 Bug Fixes

* correct fetchProcess API call and remove temporary workaround ([d9fe679](https://github.com/nicocapalbo/dmbdb/commit/d9fe679b2a499bdce7a8754491616ef5d76975d1))


### 🤡 Other Changes

* code cleanup ([62fa622](https://github.com/nicocapalbo/dmbdb/commit/62fa62285f7716c7a2b082c63fdfa420ed4b674b))
* fix .env load ([75f7cd5](https://github.com/nicocapalbo/dmbdb/commit/75f7cd514ceb8db695876e55b3b5382750c15b86))
* re-install @pinia/nuxt ([afdf349](https://github.com/nicocapalbo/dmbdb/commit/afdf349c1b041743aba7c9058e57c549ce0951c1))
* refactor /processId page ([8d1b3d1](https://github.com/nicocapalbo/dmbdb/commit/8d1b3d1afad1e540a95edbb25acc0481cdeb204c))


### 🎨 Styles

* SideBar component WIP ([f2bba30](https://github.com/nicocapalbo/dmbdb/commit/f2bba30330ed066339eab7d57e5935b1d0214e88))

## [1.7.2](https://github.com/nicocapalbo/dmbdb/compare/v1.7.1...v1.7.2) (2025-03-19)


### 🤡 Other Changes

* add GitHub Actions workflow to announce releases on Discord ([f5bd5ef](https://github.com/nicocapalbo/dmbdb/commit/f5bd5eff8b4dacab452c7aacad2f4f907bc9b4a5))

## [1.7.1](https://github.com/nicocapalbo/dmbdb/compare/v1.7.0...v1.7.1) (2025-03-19)


### 🐛 Bug Fixes

* use environment variable for DMB_API_URL in proxy middleware ([9422d1c](https://github.com/nicocapalbo/dmbdb/commit/9422d1c4f7de4967dc6adb9b5958a7240ae9178d))

## [1.7.0](https://github.com/nicocapalbo/dmbdb/compare/v1.6.2...v1.7.0) (2025-03-18)


### ✨ Features

* add service logs functionality with filtering and download options ([3679286](https://github.com/nicocapalbo/dmbdb/commit/3679286cff1602883b05c78a8e1d051a3e6f8003))


### 🤡 Other Changes

* update dependencies and disable telemetry ([2af1143](https://github.com/nicocapalbo/dmbdb/commit/2af1143f2f6d06b14e7861b76b7677922fd2bd05))

## [1.6.2](https://github.com/nicocapalbo/dmbdb/compare/v1.6.1...v1.6.2) (2025-03-15)


### 🐛 Bug Fixes

* selectComponent ([b4a895c](https://github.com/nicocapalbo/dmbdb/commit/b4a895c0aeadbb80208b2691fdccde6fc65e7129))
* selectComponent ([6a39312](https://github.com/nicocapalbo/dmbdb/commit/6a39312516f23bcf90a1007aa30944a0147cb5a9))

## [1.6.1](https://github.com/nicocapalbo/dmbdb/compare/v1.6.0...v1.6.1) (2025-03-15)


### 🐛 Bug Fixes

* selectComponent - mobile view ([#18](https://github.com/nicocapalbo/dmbdb/issues/18)) ([6e7ac3f](https://github.com/nicocapalbo/dmbdb/commit/6e7ac3fcea6ee1b5728c9667f21a345c672ce665))

## [1.6.0](https://github.com/nicocapalbo/dmbdb/compare/v1.5.1...v1.6.0) (2025-03-14)


### ✨ Features

* tailwind colors trial ([2699671](https://github.com/nicocapalbo/dmbdb/commit/2699671f2dbd6d163c3b3f6215fc7597ec3e33bc))


### 🛠️ Refactors

* minor modifications ([799a5cf](https://github.com/nicocapalbo/dmbdb/commit/799a5cfcdf5b8c0871c4d51ec59e1e80abf10b78))
* realTimeLogs page refactor + css cleanup + minor style changes ([c8c8876](https://github.com/nicocapalbo/dmbdb/commit/c8c88763b73463a7a43e7fe235a59935b71bf09c))
* realTimeLogs page refactor + css cleanup + minor style changes ([e883b6a](https://github.com/nicocapalbo/dmbdb/commit/e883b6a93387659ddcef9d9b66078ed7cae92620))

## [1.5.1](https://github.com/nicocapalbo/dmbdb/compare/v1.5.0...v1.5.1) (2025-03-14)


### 🐛 Bug Fixes

* **websocket:** prevent redefinition of $socket and improve connection handling ([49793da](https://github.com/nicocapalbo/dmbdb/commit/49793daa9ba092f3c5ea28f72da4525ca1abc215))

## [1.5.0](https://github.com/nicocapalbo/dmbdb/compare/v1.4.0...v1.5.0) (2025-03-07)


### ✨ Features

* **rtl:** update log name ([8b6a14f](https://github.com/nicocapalbo/dmbdb/commit/8b6a14fdabaa7be9f34aa0bc42e31a1a02866e87))
* secrets.RELEASE_PLEASE_TOKEN ([cc95346](https://github.com/nicocapalbo/dmbdb/commit/cc95346d66e23d9f8c67d363b22b3202472f3965))


### 🐛 Bug Fixes

* **release-please-config:** set include-component-in-tag false ([fda8232](https://github.com/nicocapalbo/dmbdb/commit/fda8232dac2951da87aa891d8835473eb6a80e53))


### 🤡 Other Changes

* **main:** release dmbdb 1.2.2 ([#13](https://github.com/nicocapalbo/dmbdb/issues/13)) ([#6](https://github.com/nicocapalbo/dmbdb/issues/6)) ([50bdef9](https://github.com/nicocapalbo/dmbdb/commit/50bdef910211645fbfe61055464ba03505762d00))
* **main:** release dmbdb 1.2.3 ([#14](https://github.com/nicocapalbo/dmbdb/issues/14)) ([#7](https://github.com/nicocapalbo/dmbdb/issues/7)) ([c11962b](https://github.com/nicocapalbo/dmbdb/commit/c11962b428729118f281d4da9bd7608d1cb228f5))
* **main:** release dmbdb 1.3.0 ([3f106f1](https://github.com/nicocapalbo/dmbdb/commit/3f106f1df687924dd928bf3603b05a934b496cc1))
* **main:** release dmbdb 1.4.0 ([4003988](https://github.com/nicocapalbo/dmbdb/commit/4003988bbbd55b979c019acb3c636f34aa0cad33))
* **main:** release dmbdb 1.4.0 ([#9](https://github.com/nicocapalbo/dmbdb/issues/9)) ([eaa62bf](https://github.com/nicocapalbo/dmbdb/commit/eaa62bf1765788b327f1e6c0bea47de7577028b3))
* **main:** release dmbdb 1.4.0 ([#9](https://github.com/nicocapalbo/dmbdb/issues/9)) ([#10](https://github.com/nicocapalbo/dmbdb/issues/10)) ([50f49d9](https://github.com/nicocapalbo/dmbdb/commit/50f49d960f037be498d748530e0c5c3501829b63))

## [1.4.0](https://github.com/nicocapalbo/dmbdb/compare/dmbdb-v1.3.0...dmbdb-v1.4.0) (2025-03-06)


### ✨ Features

* **rtl:** update log name ([8b6a14f](https://github.com/nicocapalbo/dmbdb/commit/8b6a14fdabaa7be9f34aa0bc42e31a1a02866e87))


### 🤡 Other Changes

* **main:** release dmbdb 1.2.2 ([#13](https://github.com/nicocapalbo/dmbdb/issues/13)) ([#6](https://github.com/nicocapalbo/dmbdb/issues/6)) ([50bdef9](https://github.com/nicocapalbo/dmbdb/commit/50bdef910211645fbfe61055464ba03505762d00))
* **main:** release dmbdb 1.2.3 ([#14](https://github.com/nicocapalbo/dmbdb/issues/14)) ([#7](https://github.com/nicocapalbo/dmbdb/issues/7)) ([c11962b](https://github.com/nicocapalbo/dmbdb/commit/c11962b428729118f281d4da9bd7608d1cb228f5))

## [1.3.0](https://github.com/nicocapalbo/dmbdb/compare/dmbdb-v1.2.3...dmbdb-v1.3.0) (2025-02-28)


### ✨ Features

* **rtl:** update log name ([8b6a14f](https://github.com/nicocapalbo/dmbdb/commit/8b6a14fdabaa7be9f34aa0bc42e31a1a02866e87))


### 🤡 Other Changes

* **main:** release dmbdb 1.2.2 ([#13](https://github.com/nicocapalbo/dmbdb/issues/13)) ([#6](https://github.com/nicocapalbo/dmbdb/issues/6)) ([50bdef9](https://github.com/nicocapalbo/dmbdb/commit/50bdef910211645fbfe61055464ba03505762d00))
* **main:** release dmbdb 1.2.3 ([#14](https://github.com/nicocapalbo/dmbdb/issues/14)) ([#7](https://github.com/nicocapalbo/dmbdb/issues/7)) ([c11962b](https://github.com/nicocapalbo/dmbdb/commit/c11962b428729118f281d4da9bd7608d1cb228f5))

## [1.2.3](https://github.com/I-am-PUID-0/dmbdb/compare/dmbdb-v1.2.2...dmbdb-v1.2.3) (2025-02-28)


### 🛠️ Refactors

* **pnpm:** update lockfile, pin pnpm version, add postCreateCommand ([d569954](https://github.com/I-am-PUID-0/dmbdb/commit/d56995405cf8f126e2937ecdd065fbc6e87be531))

## [1.2.2](https://github.com/I-am-PUID-0/dmbdb/compare/dmbdb-v1.2.1...dmbdb-v1.2.2) (2025-02-28)


### 🚀 CI/CD Pipeline

* **workflow:** add GitHub Actions workflow for conventional commits ([1986fab](https://github.com/I-am-PUID-0/dmbdb/commit/1986fabe6e2e9f6df6bfaeff47014af3abff8d4d))

## [1.2.1](https://github.com/I-am-PUID-0/dmbdb/compare/dmbdb-v1.2.0...dmbdb-v1.2.1) (2025-02-28)


### 🐛 Bug Fixes

* **proxy:** resolve WebSocket proxy crash due to undefined 'on' property ([b6f41c6](https://github.com/I-am-PUID-0/dmbdb/commit/b6f41c63824fc818426d270fe340bc61b83555b9))

## [1.2.0](https://github.com/I-am-PUID-0/dmbdb/compare/dmbdb-v1.1.0...dmbdb-v1.2.0) (2025-02-28)


### ✨ Features

* **rtl:** update log name ([8b6a14f](https://github.com/I-am-PUID-0/dmbdb/commit/8b6a14fdabaa7be9f34aa0bc42e31a1a02866e87))


### 🐛 Bug Fixes

* **proxy:** MaxListenersExceededWarning, adds uiServiceProxy ([ea89d00](https://github.com/I-am-PUID-0/dmbdb/commit/ea89d00510ee57783863f9535eda0edbb223a5a1))


### 🤡 Other Changes

* **deps:** consolidate dependency updates ([d8f6287](https://github.com/I-am-PUID-0/dmbdb/commit/d8f62871ec261d3580196d28cd04b35977d4ff6c))


### 🚀 CI/CD Pipeline

* **devcontainer:** add devcontainer & dependabot ([803e636](https://github.com/I-am-PUID-0/dmbdb/commit/803e636f7dc0667473b90370a76e0f6366c0fca0))
* **release-please:** add release-please workflow ([f81af57](https://github.com/I-am-PUID-0/dmbdb/commit/f81af57c54c0174c03114c84ab4ffbe56a89da83))
* **release-please:** add workflow_dispatch ([bda2030](https://github.com/I-am-PUID-0/dmbdb/commit/bda2030d4e6849296c20bb87b785bb8a3e21fb76))


### 🛠️ Refactors

* **dependabot:** add github-actions & npm checks ([#1](https://github.com/I-am-PUID-0/dmbdb/issues/1)) ([3aff0e4](https://github.com/I-am-PUID-0/dmbdb/commit/3aff0e4e3234e3e71ad16a71a705b71da17da636))
* **release-please:** add config and manifest ([63f978b](https://github.com/I-am-PUID-0/dmbdb/commit/63f978b76c7d17fdb448e0174f862ce127040f34))
* **release-please:** re-add manifest, change to release-type: simple ([da1e0e0](https://github.com/I-am-PUID-0/dmbdb/commit/da1e0e0dcf40eb159a4215ced7879df33a88c9fd))
* **release-please:** remove manifest ([6e0bc27](https://github.com/I-am-PUID-0/dmbdb/commit/6e0bc27cd27eb49a9ff14867ba3e0d68832e887d))
* **release-please:** remove release-type ([980dc78](https://github.com/I-am-PUID-0/dmbdb/commit/980dc7861488bc1fcff30a34ce094d289f4cfaa4))
