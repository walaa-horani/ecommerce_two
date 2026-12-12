// Public surface of the event bus for modules (contracts + outbox only).
// Runtime pieces (relay, consumers, monitor) are imported by src/workers and src/app directly.
export * from "./contracts";
export { writeOutbox } from "./outbox";
export type { ConsumerName } from "./subscriptions";
