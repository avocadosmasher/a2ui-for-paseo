/**
 * Loads vendored official A2UI conformance cases (Apache-2.0, see LICENSE in this folder;
 * source: https://github.com/a2ui-project/a2ui/tree/main/conformance/core at commit
 * aaf3b14ece0688a1818bd968cf2991ed85899d8e).
 */
import { parse } from "yaml";
import dataContext from "./data_context.yaml?raw";
import dataDeletion from "./data_deletion.yaml?raw";
import dataModel from "./data_model.yaml?raw";
import expressions from "./expressions.yaml?raw";
import functions from "./functions.yaml?raw";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ConformanceCase = Record<string, any> & { name: string; action: string };

const sources = { dataContext, dataDeletion, dataModel, expressions, functions };

export function loadCases(file: keyof typeof sources): ConformanceCase[] {
  return parse(sources[file]) as ConformanceCase[];
}
