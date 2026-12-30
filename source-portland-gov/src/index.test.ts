import { testFixtures } from "@pma/source-sdk/testing/vitest";

import plugin from "./index.ts";

testFixtures(plugin, new URL("../fixtures/", import.meta.url));
