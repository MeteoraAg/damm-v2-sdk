import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  extractPdasVisitor,
  rootNodeFromAnchorWithoutDefaultVisitor,
} from "@codama/nodes-from-anchor";
import { renderVisitor } from "@codama/renderers-js";
import {
  createFromRoot,
  deduplicateIdenticalDefinedTypesVisitor,
  getCommonInstructionAccountDefaultRules,
  setFixedAccountSizesVisitor,
  setInstructionAccountDefaultValuesVisitor,
  transformU8ArraysToBytesVisitor,
} from "codama";

const root = fileURLToPath(new URL(".", import.meta.url));
const idl = JSON.parse(readFileSync(`${root}src/idl/cp_amm.json`, "utf8"));

// The program reads these three bytemuck structs out of the fee bytes of a pool
// or config, which carry no discriminator. Listed as accounts, Codama would
// render them with one; as types it renders the codec that matches the bytes.
const feeStructs = new Set([
  "PodAlignedFeeMarketCapScheduler",
  "PodAlignedFeeRateLimiter",
  "PodAlignedFeeTimeScheduler",
]);
idl.accounts = idl.accounts.filter((account) => !feeStructs.has(account.name));

// src/constants.ts exports these names as the numbers the SDK's math takes.
const sdkConstants = new Set([
  "BIN_STEP_BPS_DEFAULT",
  "CURRENT_POOL_VERSION",
  "FEE_DENOMINATOR",
  "MAX_FEE_NUMERATOR_V0",
  "MAX_FEE_NUMERATOR_V1",
  "MIN_FEE_NUMERATOR",
  "SPLIT_POSITION_DENOMINATOR",
]);
idl.constants = idl.constants.filter(
  (constant) => !sdkConstants.has(constant.name),
);

const codama = createFromRoot(rootNodeFromAnchorWithoutDefaultVisitor(idl));
codama.update(extractPdasVisitor());
codama.update(deduplicateIdenticalDefinedTypesVisitor());
codama.update(setFixedAccountSizesVisitor());
// Codama's common rules default `tokenProgram` to the SPL Token program. The
// reward instructions take the reward mint's token program in that account,
// so their builders take it from the caller.
const accountDefaultRules = getCommonInstructionAccountDefaultRules().filter(
  (rule) => !rule.account.test("tokenProgram"),
);
codama.update(setInstructionAccountDefaultValuesVisitor(accountDefaultRules));
codama.update(transformU8ArraysToBytesVisitor());

await codama.accept(
  renderVisitor(root, {
    generatedFolder: "src/generated",
    kitImportStrategy: "rootOnly",
    syncPackageJson: false,
  }),
);
