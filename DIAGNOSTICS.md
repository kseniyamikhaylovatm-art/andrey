# Diagnóstico ELE

The pilot is integrated into the existing Mi español application. The approved pilot is enabled on the regular production site. The navigation and server routes are off by default in development and demo deployments. Independent tests also use playable original starter items (version 1) as preliminary practice. Assignments and new author drafts still follow the approval workflow. Explicit environment flags override those defaults.

## Local and staging setup

Create an isolated data directory with fake profiles only. In an existing checkout run:

```sh
npm ci
DIAGNOSTICS_ENABLED=true DIAGNOSTICS_PILOT_ENABLED=true DATA_DIR=./data-ele-pilot npm run dev
```

For role checks use a separate staging teacher code and session secret in the environment, then create and sign in as a test learner. Open Diagnóstico from the menu or Progress. Learners select a level and start a skill test directly. Teachers can preview tests from the selected learner’s workspace. Preview attempts are private to the teacher, excluded from learner history and item statistics. The owner can try playable drafts; independent learner tests also use playable original starter items. The owner also has access to the private bank. Use `DIAGNOSTICS_ENABLED=true` alone for authoring without learner attempts.

The database automatically creates `ele_bank` and `ele_attempts` and imports the 72 supplied tasks as draft only. No existing student-state JSON changes on migration. To roll back the runtime, turn off both flags and deploy the prior code. Preserve a consistent SQLite backup before off-site migrations. The previous application ignores the extra tables. Do not copy pilot data into production by replacing the production database.

## Authoring and evidence

Review each item for language, rights, accessibility, scoring and fit. The bank's JSON editor saves a new immutable version. Approving a pilot version requires an explicit confirmation. Removing a pilot version from new attempts preserves earlier attempts and their version references.

For listening, attach and audition the real examiner recording; the private seed script stays on the server. Written/recorded production needs a criterion rubric with an `anchors` object mapping each criterion ID to four reviewed descriptors, plus `requires_local_anchors: false`. For bounded dialogue author `scenario.turns` in the order OPEN, GOAL, CONSTRAINT, OPTIONS, CONFIRM and upload a reviewed examiner recording for each. The learner hears only the current turn. This fixed five-turn pilot supplies a standardized voice sequence with limited repeats, without adaptive branching.

The report separates abstentions, skips and technical problems and indicates repeated material. The owner can inspect first-exposure counts, accepted closed responses and missingness by item version. Multiple turns or answers from one context do not increase the count of independent observations. A score describes one task. Teachers can add dated manual reviews; prior entries remain in the report. No API in this pilot reports a calibrated CEFR level.

Media uploads accept recognized audio containers up to 5 MB and are stored with the attempt or task. Recorder requests are explicit and capped at two minutes. Review in app or remove the attempt and its embedded recordings. Discuss retention and secure backup deletion before any real-user deployment. Data stored in pilot exports must follow the same retention and access policy.

## Optional providers

Set `ANTHROPIC_API_KEY` and `DIAGNOSTICS_RATER_MODEL` for text review, or `OPENAI_API_KEY` and `DIAGNOSTICS_TRANSCRIPTION_MODEL` for Spanish audio transcription. The teacher explicitly requests provider processing; the learner authorizes each answer. Provider timeouts or invalid outputs leave an answer available for manual review. Text ratings validate exact Unicode evidence spans. Provider request IDs, model and text token usage are stored in the result. Transcripts have no timing or prosody score. No pronunciation score is inferred from transcripts. For Spanish (Spain) scripted read-aloud, configure `DIAGNOSTICS_AZURE_SPEECH_RESOURCE` and `DIAGNOSTICS_AZURE_SPEECH_KEY` and upload a mono PCM WAV recorded at 16 kHz, at most 30 seconds. Azure values retain their own units; there is no automated prosody or level interpretation. See [Microsoft Speech REST](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short).

## Checks and boundaries

```sh
npm run build
npm test
DIAGNOSTICS_ENABLED=true DIAGNOSTICS_PILOT_ENABLED=true npm run test:e2e -- tests/browser/diagnostics.spec.ts
```

The supplied materials are drafts. Provider calls with live credentials, recordings on actual Safari/mobile hardware, live verification of Azure metrics, spontaneous phonology, adaptive voice dialogue, calibrated classification, equivalent forms/linking, psychometric item analysis, accessibility and load audits, approved retention and the production rollout remain separate milestones. Use this application for an approved low-stakes pilot with synthetic/test profiles until those conditions are reviewed.
