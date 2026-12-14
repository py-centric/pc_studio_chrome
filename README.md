# @pycentric/studio-chrome

Lightweight, zero-dependency shared primitives for PyCentric Studio-originated workbenches (`StrataArch`, `Consortia`, `SiliconIndex`, `Mzansi Civic Atlas`, `SafeCorridor`, `Docuverse`, `OSS Radar`):

- **Tri-Theme & Calm Mode** (`src/theme.ts`, `src/studio-chrome.css`): Synchronizes `pycentric_calm_mode`, `html[data-calm="true"]`, and Light/Dark/High-Contrast preferences without overriding each Studio export's native Tailwind v4 / D3 / Three.js layout.
- **90%-95% Desktop Viewport Container** (`.pc-studio-viewport`): Eliminates narrow `1220px`/`1440px` bottlenecks on widescreen monitors.
- **Sovereign AI Port Contract** (`src/aiAdvisorPort.ts`): Provider-agnostic contract replacing `@google/genai` browser SDK calls.
- **Canonical Cloud & Step Functions Quota Engine** (`src/resourceConstraints.ts`): Evaluates AWS Step Functions (`256 KB` payload, `25,000` history events, `4,000/s` burst / `1,500/s` sustained transition rate, `300s` Express duration, `10,000` Distributed Map concurrency), EventBridge/SQS, Kafka/PubSub, gRPC, Lambda, API Gateway, and DB connection limits across `interactive`, `diagnostics-only`, and `strict-gate` enforcement modes.
