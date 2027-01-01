import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  extractPdasVisitor,
  rootNodeFromAnchorWithoutDefaultVisitor,
} from "@codama/nodes-from-anchor";
import { getRenderMapVisitor } from "@codama/renderers-go";
import {
  createFromRoot,
  deduplicateIdenticalDefinedTypesVisitor,
  updateProgramsVisitor,
} from "codama";

const root = fileURLToPath(new URL(".", import.meta.url));
const idl = JSON.parse(readFileSync(`${root}../src/idl/cp_amm.json`, "utf8"));

// The SDK is for users of the program. Instructions that only an admin or an
// operator can send are left out, with their events.
const operatorInstructions = new Set([
  "claim_protocol_fee2",
  "close_config",
  "close_operator_account",
  "close_token_badge",
  "create_config",
  "create_dynamic_config",
  "create_operator_account",
  "create_token_badge",
  "dummy_ix",
  "fix_pool_fee_params",
  "set_pool_status",
  "update_pool_fees",
  "zero_pool_rate_limiter",
]);
const operatorEvents = new Set([
  "EvtClaimProtocolFee2",
  "EvtCloseConfig",
  "EvtCreateConfig",
  "EvtCreateDynamicConfig",
  "EvtCreateTokenBadge",
  "EvtSetPoolStatus",
  "EvtUpdatePoolFees",
  "EvtZeroPoolRateLimiter",
]);
const accounts = new Set(["Config", "Pool", "Position", "Vesting"]);
// The layouts of the fee bytes, which the IDL types as plain byte arrays.
const feeStructs = [
  "BorshFeeMarketCapScheduler",
  "BorshFeeRateLimiter",
  "BorshFeeTimeScheduler",
  "PodAlignedFeeMarketCapScheduler",
  "PodAlignedFeeRateLimiter",
  "PodAlignedFeeTimeScheduler",
];

const withoutOperators = idl.instructions.filter(
  ({ name }) => !operatorInstructions.has(name),
);
if (
  idl.instructions.length - withoutOperators.length !==
  operatorInstructions.size
) {
  throw new Error(
    `The IDL misses one of ${[...operatorInstructions].join(", ")}`,
  );
}
idl.instructions = withoutOperators;
idl.accounts = idl.accounts.filter(({ name }) => accounts.has(name));
idl.events = idl.events.filter(({ name }) => !operatorEvents.has(name));

const types = new Map(idl.types.map((type) => [type.name, type]));
const used = new Set();
function use(node) {
  if (node === null || typeof node !== "object") return;
  const name = node.defined?.name;
  if (name && !used.has(name)) {
    used.add(name);
    use(types.get(name));
  }
  Object.values(node).forEach(use);
}
use(idl.instructions);
for (const { name } of [...idl.accounts, ...idl.events]) {
  use({ defined: { name } });
}
for (const name of feeStructs) {
  use({ defined: { name } });
}
idl.types = idl.types.filter(({ name }) => used.has(name));

// The renderer has no events. An event is encoded like an account, a
// discriminator and the fields, so it is rendered as one.
idl.accounts.push(...idl.events);
idl.events = [];

const codama = createFromRoot(rootNodeFromAnchorWithoutDefaultVisitor(idl));
codama.update(extractPdasVisitor());
codama.update(deduplicateIdenticalDefinedTypesVisitor());
codama.update(updateProgramsVisitor({ cpAmm: { name: "cpamm" } }));

const output = `${root}cpamm`;
rmSync(output, { recursive: true, force: true });
mkdirSync(output);
let optionalFields = 0;
for (const [path, { content }] of codama.accept(getRenderMapVisitor())) {
  writeFileSync(
    `${output}/${path.replace("account_evt_", "event_")}`,
    content
      .replace(/^(\/\/ (Evt\w+) is the `\2`) account\.$/m, "$1 event.")
      // Without the tag the encoder leaves out the byte that says whether the
      // option has a value.
      .replace(/^\s+\w+\s+\*\w+(\.\w+)?$/gm, (field) => {
        optionalFields++;
        return `${field} \`bin:"optional"\``;
      }),
  );
}
const wantOptionalFields = idl.types
  .flatMap(({ type }) => type.fields ?? [])
  .filter(({ type }) => type?.option).length;
if (optionalFields !== wantOptionalFields) {
  throw new Error(
    `Tagged ${optionalFields} optional fields, the IDL has ${wantOptionalFields}`,
  );
}

const gofmt = spawnSync("gofmt", ["-w", output], { encoding: "utf8" });
if (gofmt.status !== 0) {
  throw gofmt.error ?? new Error(gofmt.stderr);
}
