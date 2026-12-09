/*!
 * @license
 * A2UI Express compiler, vendored. GENERATED FILE: do not edit it.
 *
 * Built from @a2ui/agent 0.3.0 by scripts/vendor/build-express.mjs
 * (npm run build:express) with scripts/vendor/a2ui-express.entry.mjs as the entry.
 * It is a subset of the packages below: 17 of their modules, bundled into one file
 * with unused code and comments removed. It is not the work of, nor endorsed by,
 * their authors. Full licence texts: THIRD_PARTY_NOTICES.md at the plugin root.
 *
 * Bundled packages:
 *   @a2ui/agent 0.3.0 (Apache-2.0) https://github.com/a2ui-project/a2ui
 *   @a2ui/web_core 0.17.0 (Apache-2.0) https://github.com/a2ui-project/a2ui
 *   antlr4ng 3.0.16 (BSD-3-Clause) https://github.com/mike-lischke/antlr4ng
 *
 * ------------------------------------------------------------------------
 * @a2ui/agent, @a2ui/web_core:
 *
 * Copyright 2024 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * ------------------------------------------------------------------------
 * antlr4ng:
 *
 * [The "BSD license"]
 * Copyright (c) 2012-2023 The ANTLR Project. All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions
 * are met:
 *
 * 1. Redistributions of source code must retain the above copyright
 * notice, this list of conditions and the following disclaimer.
 *
 * 2. Redistributions in binary form must reproduce the above copyright
 * notice, this list of conditions and the following disclaimer in the
 * documentation and/or other materials provided with the distribution.
 *
 * 3. Neither name of copyright holders nor the names of its contributors
 * may be used to endorse or promote products derived from this software
 * without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
 * ``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
 * LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
 * A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR
 * CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
 * EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
 * PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
 * PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
 * LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
 * NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
// node_modules/@a2ui/web_core/src/errors.js
var A2uiError = class extends Error {
	constructor(message, code = "UNKNOWN_ERROR", context) {
		super(message);
		this.name = this.constructor.name;
		this.code = code;
		if (context?.path !== void 0) this.path = context.path;
		if (context?.surfaceId !== void 0) this.surfaceId = context.surfaceId;
		if (context?.functionCallId !== void 0) this.functionCallId = context.functionCallId;
		if (Error.captureStackTrace) Error.captureStackTrace(this, this.constructor);
	}
};
var A2uiCatalogError = class extends A2uiError {
	constructor(message, code = "CATALOG_ERROR", context) {
		super(message, code, context);
	}
};
var RpcErrorCode;
(function(RpcErrorCode) {
	RpcErrorCode["INVALID_FUNCTION_CALL"] = "INVALID_FUNCTION_CALL";
	RpcErrorCode["EXECUTION_ERROR"] = "EXECUTION_ERROR";
	RpcErrorCode["UNKNOWN_FUNCTION"] = "UNKNOWN_FUNCTION";
	RpcErrorCode["UNKNOWN_ERROR"] = "UNKNOWN_ERROR";
	RpcErrorCode["TIMEOUT"] = "TIMEOUT";
	RpcErrorCode["CANCELLED"] = "CANCELLED";
	RpcErrorCode["DISPOSED"] = "DISPOSED";
	RpcErrorCode["DUPLICATE"] = "DUPLICATE";
	RpcErrorCode["NO_LISTENER"] = "NO_LISTENER";
	RpcErrorCode["TOO_MANY_PENDING"] = "TOO_MANY_PENDING";
})(RpcErrorCode || (RpcErrorCode = {}));

// node_modules/@a2ui/web_core/src/common/uax31.js
const UAX31_IDENTIFIER = new RegExp("^[\\p{XID_Start}_][\\p{XID_Continue}]*$", "u");
function isValidUax31Identifier(name, allowLeadingAt = false) {
	if (!name) return false;
	const testName = allowLeadingAt && name.startsWith("@") ? name.slice(1) : name;
	return UAX31_IDENTIFIER.test(testName);
}

// node_modules/@a2ui/web_core/src/common/semver.js
const SEMVER_REGEX = /^[vV]?(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
function normalizeVersionString(version) {
	if (!version || typeof version !== "string") return "";
	const text = version.trim().replace(/^[vV]/, "");
	const dashIdx = text.indexOf("-");
	const plusIdx = text.indexOf("+");
	let splitIdx = text.length;
	if (dashIdx !== -1 && plusIdx !== -1) splitIdx = Math.min(dashIdx, plusIdx);
	else if (dashIdx !== -1) splitIdx = dashIdx;
	else if (plusIdx !== -1) splitIdx = plusIdx;
	return `${text.slice(0, splitIdx).replace(/_/g, ".")}${text.slice(splitIdx)}`;
}
function parseSemVer(versionStr) {
	if (!versionStr || typeof versionStr !== "string") return null;
	const match = versionStr.trim().match(SEMVER_REGEX);
	if (!match) return null;
	return {
		major: parseInt(match[1], 10),
		minor: parseInt(match[2], 10),
		patch: match[3] !== void 0 ? parseInt(match[3], 10) : 0,
		prerelease: match[4] ? match[4].split(".") : [],
		build: match[5] ? match[5].split(".") : []
	};
}
function toSemVer(v) {
	if (!v) return null;
	if (typeof v === "object") {
		const obj = v;
		if (typeof obj.major !== "number" || !Number.isInteger(obj.major) || obj.major < 0 || typeof obj.minor === "number" && (!Number.isInteger(obj.minor) || obj.minor < 0) || typeof obj.patch === "number" && (!Number.isInteger(obj.patch) || obj.patch < 0)) return null;
		return {
			major: obj.major,
			minor: typeof obj.minor === "number" ? obj.minor : 0,
			patch: typeof obj.patch === "number" ? obj.patch : 0,
			prerelease: Array.isArray(obj.prerelease) ? obj.prerelease : [],
			build: Array.isArray(obj.build) ? obj.build : []
		};
	}
	return parseSemVer(normalizeVersionString(v));
}
function comparePrereleaseId(idA, idB) {
	const isNumA = /^\d+$/.test(idA);
	const isNumB = /^\d+$/.test(idB);
	if (isNumA && isNumB) {
		if (idA.length !== idB.length) return idA.length - idB.length;
		if (idA < idB) return -1;
		if (idA > idB) return 1;
		return 0;
	}
	if (isNumA) return -1;
	if (isNumB) return 1;
	if (idA < idB) return -1;
	if (idA > idB) return 1;
	return 0;
}
function comparePrereleaseLists(preA, preB) {
	if (preA.length === 0 && preB.length === 0) return 0;
	if (preA.length === 0) return 1;
	if (preB.length === 0) return -1;
	const minLen = Math.min(preA.length, preB.length);
	for (let i = 0; i < minLen; i++) {
		const diff = comparePrereleaseId(preA[i], preB[i]);
		if (diff !== 0) return diff;
	}
	return preA.length - preB.length;
}
function compareSemVer(a, b) {
	const versionA = toSemVer(a);
	const versionB = toSemVer(b);
	if (!versionA && !versionB) return 0;
	if (!versionA) return -1;
	if (!versionB) return 1;
	if (versionA.major !== versionB.major) return versionA.major - versionB.major;
	if (versionA.minor !== versionB.minor) return versionA.minor - versionB.minor;
	if (versionA.patch !== versionB.patch) return versionA.patch - versionB.patch;
	return comparePrereleaseLists(versionA.prerelease, versionB.prerelease);
}
function isAtLeastVersion$1(version, minVersion) {
	if (!version) return false;
	const parsed = toSemVer(version);
	const minParsed = toSemVer(minVersion);
	if (!parsed || !minParsed) return false;
	return compareSemVer(parsed, minParsed) >= 0;
}

// node_modules/@a2ui/web_core/src/v0_9/standard_defs.js
const V09_STANDARD_DEFS = {
	"ComponentId": {
		"type": "string",
		"description": "The unique identifier for a component, used for both definitions and references within the same surface."
	},
	"AccessibilityAttributes": {
		"type": "object",
		"description": "Attributes to enhance accessibility when using assistive technologies like screen readers.",
		"properties": {
			"label": {
				"$ref": "#/$defs/DynamicString",
				"description": "A short string, typically 1 to 3 words, used by assistive technologies to convey the purpose or intent of an element. For example, an input field might have an accessible label of 'User ID' or a button might be labeled 'Submit'."
			},
			"description": {
				"$ref": "#/$defs/DynamicString",
				"description": "Additional information provided by assistive technologies about an element such as instructions, format requirements, or result of an action. For example, a mute button might have a label of 'Mute' and a description of 'Silences notifications about this conversation'."
			}
		}
	},
	"ComponentCommon": {
		"type": "object",
		"properties": {
			"id": { "$ref": "#/$defs/ComponentId" },
			"accessibility": { "$ref": "#/$defs/AccessibilityAttributes" }
		},
		"required": ["id"]
	},
	"ChildList": { "oneOf": [{
		"type": "array",
		"description": "A static list of child component IDs.",
		"items": { "$ref": "#/$defs/ComponentId" }
	}, {
		"type": "object",
		"description": "A template for generating a dynamic list of children from a data model list. The `componentId` is the component to use as a template.",
		"properties": {
			"componentId": { "$ref": "#/$defs/ComponentId" },
			"path": {
				"type": "string",
				"description": "The path to the list of component property objects in the data model."
			}
		},
		"required": ["componentId", "path"],
		"additionalProperties": false
	}] },
	"DataBinding": {
		"type": "object",
		"properties": { "path": {
			"type": "string",
			"description": "A JSON Pointer path to a value in the data model."
		} },
		"required": ["path"],
		"additionalProperties": false
	},
	"DynamicValue": {
		"description": "A value that can be a literal, a path, or a function call returning any type.",
		"oneOf": [
			{ "type": "string" },
			{ "type": "number" },
			{ "type": "boolean" },
			{ "type": "array" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"DynamicString": {
		"description": "Represents a string",
		"oneOf": [
			{ "type": "string" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "allOf": [{ "$ref": "#/$defs/FunctionCall" }, { "properties": { "returnType": { "const": "string" } } }] }
		]
	},
	"DynamicNumber": {
		"description": "Represents a value that can be either a literal number, a path to a number in the data model, or a function call returning a number.",
		"oneOf": [
			{ "type": "number" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "allOf": [{ "$ref": "#/$defs/FunctionCall" }, { "properties": { "returnType": { "const": "number" } } }] }
		]
	},
	"DynamicBoolean": {
		"description": "A boolean value that can be a literal, a path, or a function call returning a boolean.",
		"oneOf": [
			{ "type": "boolean" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "allOf": [{ "$ref": "#/$defs/FunctionCall" }, { "properties": { "returnType": { "const": "boolean" } } }] }
		]
	},
	"DynamicStringList": {
		"description": "Represents a value that can be either a literal array of strings, a path to a string array in the data model, or a function call returning a string array.",
		"oneOf": [
			{
				"type": "array",
				"items": { "type": "string" }
			},
			{ "$ref": "#/$defs/DataBinding" },
			{ "allOf": [{ "$ref": "#/$defs/FunctionCall" }, { "properties": { "returnType": { "const": "array" } } }] }
		]
	},
	"FunctionCall": {
		"type": "object",
		"description": "Invokes a named function on the client.",
		"properties": {
			"call": {
				"type": "string",
				"description": "The name of the function to call."
			},
			"args": {
				"type": "object",
				"description": "Arguments passed to the function.",
				"additionalProperties": { "anyOf": [{ "$ref": "#/$defs/DynamicValue" }, {
					"type": "object",
					"description": "A literal object argument (e.g. configuration)."
				}] }
			},
			"returnType": {
				"type": "string",
				"description": "The expected return type of the function call.",
				"enum": [
					"string",
					"number",
					"boolean",
					"array",
					"object",
					"any",
					"void"
				],
				"default": "boolean"
			}
		},
		"required": ["call"],
		"oneOf": [{ "$ref": "catalog.json#/$defs/anyFunction" }]
	},
	"CheckRule": {
		"type": "object",
		"description": "A single validation rule applied to an input component.",
		"properties": {
			"condition": { "$ref": "#/$defs/DynamicBoolean" },
			"message": {
				"type": "string",
				"description": "The error message to display if the check fails."
			}
		},
		"required": ["condition", "message"],
		"additionalProperties": false
	},
	"Checkable": {
		"type": "object",
		"description": "Properties for components that support client-side checks.",
		"properties": { "checks": {
			"type": "array",
			"description": "A list of checks to perform. These are function calls that must return a boolean indicating validity.",
			"items": { "$ref": "#/$defs/CheckRule" }
		} }
	},
	"Action": {
		"description": "Defines an interaction handler that can either trigger a server-side event or execute a local client-side function.",
		"oneOf": [{
			"type": "object",
			"description": "Triggers a server-side event.",
			"properties": { "event": {
				"type": "object",
				"description": "The event to dispatch to the server.",
				"properties": {
					"name": {
						"type": "string",
						"description": "The name of the action to be dispatched to the server."
					},
					"context": {
						"type": "object",
						"description": "A JSON object containing the key-value pairs for the action context. Values can be literals or paths. Use literal values unless the value must be dynamically bound to the data model. Do NOT use paths for static IDs.",
						"additionalProperties": { "$ref": "#/$defs/DynamicValue" }
					}
				},
				"required": ["name"],
				"additionalProperties": false
			} },
			"required": ["event"],
			"additionalProperties": false
		}, {
			"type": "object",
			"description": "Executes a local client-side function.",
			"properties": { "functionCall": { "$ref": "#/$defs/FunctionCall" } },
			"required": ["functionCall"],
			"additionalProperties": false
		}]
	}
};

// node_modules/@a2ui/web_core/src/v1_0/standard_defs.js
const V10_STANDARD_DEFS = {
	"ComponentId": {
		"type": "string",
		"description": "The unique identifier for a component, used for both definitions and references within the same surface."
	},
	"CallId": {
		"type": "string",
		"description": "The unique identifier for a function call."
	},
	"AccessibilityAttributes": {
		"type": "object",
		"description": "Attributes to enhance accessibility when using assistive technologies like screen readers or model understanding.",
		"properties": {
			"label": {
				"$ref": "#/$defs/DynamicString",
				"description": "A short string, typically 1 to 3 words, used by assistive technologies to convey the purpose or intent of an element. For example, an input field might have an accessible label of 'User ID' or a button might be labeled 'Submit'."
			},
			"description": {
				"$ref": "#/$defs/DynamicString",
				"description": "Additional information provided by assistive technologies about an element such as instructions, format requirements, or result of an action. For example, a mute button might have a label of 'Mute' and a description of 'Silences notifications about this conversation'."
			},
			"live": {
				"type": "string",
				"description": "Controls screen reader announcements for dynamic updates (WAI-ARIA aria-live). 'polite' waits for user pause; 'assertive' interrupts immediately for alerts.",
				"enum": [
					"off",
					"polite",
					"assertive"
				],
				"default": "off"
			},
			"hidden": {
				"$ref": "#/$defs/DynamicBoolean",
				"description": "Hides the element and its children from assistive technologies when true. Default is false."
			}
		},
		"additionalProperties": false
	},
	"Extensions": {
		"type": "object",
		"description": "Optional extension metadata. Keys MUST be Unicode identifiers (UAX #31). Keys starting with 'a2ui_' are reserved for official extensions.",
		"patternProperties": { "^[\\p{XID_Start}_][\\p{XID_Continue}]*$": {} },
		"additionalProperties": false
	},
	"ComponentCommon": {
		"type": "object",
		"properties": {
			"id": { "$ref": "#/$defs/ComponentId" },
			"@catalogId": {
				"type": "string",
				"description": "The catalog ID for this component, overriding any surface-level default catalogId."
			},
			"@accessibility": { "$ref": "#/$defs/AccessibilityAttributes" },
			"@metadata": {
				"type": "object",
				"description": "Optional component-level metadata for vendor extensions.",
				"properties": { "extensions": { "$ref": "#/$defs/Extensions" } },
				"additionalProperties": false
			}
		},
		"required": ["id"]
	},
	"Child": {
		"$ref": "#/$defs/ComponentId",
		"description": "A reference to a single child component ID."
	},
	"ChildList": { "oneOf": [{
		"type": "array",
		"description": "A static list of child component IDs.",
		"items": { "$ref": "#/$defs/ComponentId" }
	}, {
		"type": "object",
		"description": "A template for generating a dynamic list of children from a data model list. The `componentId` is the component to use as a template.",
		"properties": {
			"componentId": { "$ref": "#/$defs/ComponentId" },
			"path": {
				"type": "string",
				"description": "The path to the list of component property objects in the data model."
			}
		},
		"required": ["componentId", "path"],
		"additionalProperties": false
	}] },
	"DataBinding": {
		"type": "object",
		"properties": { "@path": {
			"type": "string",
			"description": "A JSON Pointer path to a value in the data model."
		} },
		"required": ["@path"],
		"additionalProperties": false
	},
	"DynamicValue": {
		"description": "A value that can be a literal, a path, or a function call returning any type.",
		"oneOf": [
			{ "type": "string" },
			{ "type": "number" },
			{ "type": "boolean" },
			{ "type": "array" },
			{
				"type": "object",
				"propertyNames": { "not": { "pattern": "^@([^@]|$)" } },
				"not": { "anyOf": [{ "required": ["@path"] }, { "required": ["@call"] }] }
			},
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"DynamicString": {
		"description": "Represents a string",
		"oneOf": [
			{ "type": "string" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"DynamicNumber": {
		"description": "Represents a value that can be either a literal number, a path to a number in the data model, or a function call returning a number.",
		"oneOf": [
			{ "type": "number" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"DynamicBoolean": {
		"description": "A boolean value that can be a literal, a path, or a function call returning a boolean or a validation result object (coerced to its 'valid' boolean).",
		"oneOf": [
			{ "type": "boolean" },
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"DynamicStringList": {
		"description": "Represents a value that can be either a literal array of strings, a path to a string array in the data model, or a function call returning a string array.",
		"oneOf": [
			{
				"type": "array",
				"items": { "type": "string" }
			},
			{ "$ref": "#/$defs/DataBinding" },
			{ "$ref": "#/$defs/FunctionCall" }
		]
	},
	"FunctionCommon": {
		"type": "object",
		"description": "Baseline envelope properties common to all function calls. Function-specific argument schemas ('args') are defined individually by each function in the active catalog.",
		"properties": {
			"@call": {
				"type": "string",
				"description": "The name of the function to call."
			},
			"catalogId": {
				"type": "string",
				"description": "The catalog ID for this function, overriding any surface-level default catalogId."
			}
		},
		"required": ["@call"]
	},
	"IndexSystemFunction": {
		"type": "object",
		"description": "Returns the 0-based index of the current item when rendering a dynamic list from a template. This function MUST ONLY be available when evaluating template items within a list context.",
		"properties": {
			"@call": { "const": "@index" },
			"args": {
				"type": "object",
				"properties": { "offset": {
					"$ref": "#/$defs/DynamicNumber",
					"description": "Optional. An offset to add to the 0-based index (e.g., 1 for 1-based indexing). Defaults to 0.",
					"default": 0
				} },
				"unevaluatedProperties": false
			}
		},
		"required": ["@call"],
		"unevaluatedProperties": false,
		"returnType": "number"
	},
	"FunctionCall": {
		"type": "object",
		"description": "Invokes a named function, combining common function properties with the catalog function definition.",
		"allOf": [{ "$ref": "#/$defs/FunctionCommon" }, { "oneOf": [{ "$ref": "catalog.json#/$defs/anyFunction" }, { "$ref": "#/$defs/IndexSystemFunction" }] }],
		"unevaluatedProperties": false
	},
	"CheckRule": {
		"type": "object",
		"description": "A single validation check rule applied to an input component. The condition function or path evaluates to a structured validation result object or a boolean (which is coerced to a validation result object).",
		"properties": {
			"condition": {
				"description": "Path or function call evaluating to a structured validation result object or a boolean.",
				"oneOf": [{ "$ref": "#/$defs/DataBinding" }, { "$ref": "#/$defs/FunctionCall" }]
			},
			"message": {
				"type": "string",
				"description": "Optional fallback error message."
			}
		},
		"required": ["condition"],
		"additionalProperties": false
	},
	"Checkable": {
		"type": "object",
		"description": "Properties for components that support renderer-side checks.",
		"properties": { "@checks": {
			"type": "array",
			"description": "A list of validation check rules to perform on the component.",
			"items": { "$ref": "#/$defs/CheckRule" }
		} }
	},
	"Action": {
		"description": "Defines an interaction handler that can either trigger an agent-side event or execute a local renderer-side function.",
		"oneOf": [{
			"type": "object",
			"description": "Triggers an agent-side event.",
			"properties": { "event": {
				"type": "object",
				"description": "The event to dispatch to the agent.",
				"properties": {
					"name": {
						"type": "string",
						"description": "The name of the action to be dispatched to the agent."
					},
					"userMessage": {
						"$ref": "#/$defs/DynamicString",
						"description": "An optional human-readable message describing the action performed by the user, resolved by the renderer and included in the outbound action message."
					},
					"context": {
						"type": "object",
						"description": "A JSON object containing the key-value pairs for the action context. Values can be literals or paths. Use literal values unless the value must be dynamically bound to the data model. Do NOT use paths for static IDs.",
						"additionalProperties": { "$ref": "#/$defs/DynamicValue" }
					}
				},
				"required": ["name"],
				"additionalProperties": false
			} },
			"required": ["event"],
			"additionalProperties": false
		}, {
			"type": "object",
			"description": "Executes a renderer or agent-side function.",
			"properties": { "functionCall": { "$ref": "#/$defs/FunctionCall" } },
			"required": ["functionCall"],
			"additionalProperties": false
		}]
	},
	"Surface": {
		"title": "Surface Container Component",
		"description": "The reserved canonical container component representing an A2UI surface. The Surface component is immutable and always has 'child': 'root'.",
		"type": "object",
		"allowedParents": [],
		"properties": {
			"component": { "const": "Surface" },
			"child": { "const": "root" }
		},
		"additionalProperties": false
	},
	"FunctionResponse": {
		"type": "object",
		"description": "The return response matching a callAgentFunction or callRendererFunction invocation.",
		"properties": {
			"functionCallId": {
				"$ref": "#/$defs/CallId",
				"description": "The unique ID matching the initiating function call."
			},
			"value": { "description": "The return value of the function." },
			"error": {
				"type": "object",
				"description": "An error object indicating failure of the function execution.",
				"properties": {
					"code": { "type": "string" },
					"message": { "type": "string" }
				},
				"required": ["code", "message"],
				"additionalProperties": false
			}
		},
		"required": ["functionCallId"],
		"oneOf": [{ "required": ["value"] }, { "required": ["error"] }],
		"additionalProperties": false
	}
};

// node_modules/@a2ui/agent/src/errors.js
var A2uiCompilationError = class extends A2uiError {
	constructor(message, options) {
		const parts = [message];
		if (options.line !== void 0) {
			let loc = `Line ${options.line}`;
			if (options.column !== void 0) loc += `, Col ${options.column}`;
			parts.push(loc);
		}
		if (options.helpMessage) parts.push(`Help: ${options.helpMessage}`);
		super(parts.join(" - "), "COMPILATION_ERROR");
		this.name = "A2uiCompilationError";
		this.detail = message;
		this.rawContent = options.rawContent;
		this.line = options.line;
		this.column = options.column;
		this.helpMessage = options.helpMessage;
		this.partialResults = options.partialResults ?? [];
	}
};
var A2uiCompilationParseError = class extends A2uiCompilationError {
	constructor(message, options) {
		super(message, options);
		this.name = "A2uiCompilationParseError";
	}
};
var A2uiCompilationValidationError = class extends A2uiCompilationError {
	constructor(message, options) {
		super(message, options);
		this.name = "A2uiCompilationValidationError";
	}
};

// node_modules/@a2ui/agent/src/utils/protocol-version.js
function toWireProtocolVersion(raw) {
	const normalized = normalizeVersionString(raw);
	if (!normalized) throw new A2uiCatalogError("A protocol version is required, but none was given.");
	return isAtLeastVersion$1(normalized, "1.0") ? normalized : `v${normalized}`;
}

// node_modules/@a2ui/agent/src/inference-formats/express/errors.js
var ExpressCompilerError = class extends A2uiError {
	constructor(message, helpMessage) {
		super(message, "EXPRESS_COMPILER_ERROR");
		this.name = "ExpressCompilerError";
		this.helpMessage = helpMessage;
	}
};
var ExpressParseError = class extends ExpressCompilerError {
	constructor(message, helpMessage) {
		super(message, helpMessage);
		this.name = "ExpressParseError";
	}
};
var ExpressValidationError = class extends ExpressCompilerError {
	constructor(message, helpMessage) {
		super(message, helpMessage);
		this.name = "ExpressValidationError";
	}
};
var ExpressUnknownComponentError = class extends ExpressValidationError {
	constructor(compName) {
		super(`Component '${compName}' is not defined in the catalog.`);
		this.name = "ExpressUnknownComponentError";
		this.compName = compName;
	}
};
var ExpressMissingRequiredPropertyError = class extends ExpressValidationError {
	constructor(compName, propName) {
		super(`Component '${compName}' is missing required property '${propName}'.`);
		this.name = "ExpressMissingRequiredPropertyError";
		this.compName = compName;
		this.propName = propName;
	}
};
var ExpressUnknownPropertyError = class extends ExpressValidationError {
	constructor(compName, propName, validProps) {
		const msg = `Property '${propName}' is not a valid property of component '${compName}'.`;
		const helpMsg = validProps.length > 0 ? `Component '${compName}' accepts properties: ${[...validProps].sort().join(", ")}.` : `Component '${compName}' has no configurable properties.`;
		super(msg, helpMsg);
		this.name = "ExpressUnknownPropertyError";
		this.compName = compName;
		this.propName = propName;
		this.validProps = validProps;
	}
};
var ExpressDuplicatePropertyError = class extends ExpressValidationError {
	constructor(compName, propName) {
		const msg = `Property '${propName}' of component '${compName}' was provided multiple times.`;
		const helpMsg = `Remove duplicate specification of property '${propName}' for component '${compName}'.`;
		super(msg, helpMsg);
		this.name = "ExpressDuplicatePropertyError";
		this.compName = compName;
		this.propName = propName;
	}
};
var ExpressUnknownFunctionError = class extends ExpressValidationError {
	constructor(fnName) {
		super(`Function '${fnName}' is not defined in the catalog.`);
		this.name = "ExpressUnknownFunctionError";
		this.fnName = fnName;
	}
};
var ExpressInvalidParamError = class extends ExpressValidationError {
	constructor(fnName, paramName, validParams) {
		const msg = `Argument '${paramName}' is not a valid parameter of function '${fnName}'.`;
		const helpMsg = validParams.length > 0 ? `Function '${fnName}' accepts parameters: ${[...validParams].sort().join(", ")}.` : `Function '${fnName}' accepts no parameters.`;
		super(msg, helpMsg);
		this.name = "ExpressInvalidParamError";
		this.fnName = fnName;
		this.paramName = paramName;
		this.validParams = validParams;
	}
};
var ExpressDuplicateParamError = class extends ExpressValidationError {
	constructor(fnName, paramName) {
		const msg = `Argument '${paramName}' of function '${fnName}' was provided multiple times.`;
		const helpMsg = `Remove duplicate specification of parameter '${paramName}' for function '${fnName}'.`;
		super(msg, helpMsg);
		this.name = "ExpressDuplicateParamError";
		this.fnName = fnName;
		this.paramName = paramName;
	}
};
var ExpressForbiddenDatabindingError = class extends ExpressValidationError {
	constructor(compName, propName) {
		const msg = `Property '${propName}' of component '${compName}' does not support dynamic data bindings (paths).`;
		const helpMsg = `Property '${propName}' on '${compName}' must be a static literal value, not a dynamic databinding ($path).`;
		super(msg, helpMsg);
		this.name = "ExpressForbiddenDatabindingError";
		this.compName = compName;
		this.propName = propName;
	}
};
var ExpressUndefinedRootError = class extends ExpressParseError {
	constructor(rootTarget) {
		const msg = `Root target '${rootTarget}' is not defined.`;
		const helpMsg = `Ensure root component '${rootTarget}' is assigned in your Express DSL.`;
		super(msg, helpMsg);
		this.name = "ExpressUndefinedRootError";
		this.rootTarget = rootTarget;
	}
};
var ExpressSyntaxError = class extends ExpressParseError {
	constructor(message, line, column, isLexer) {
		super(message);
		this.name = "ExpressSyntaxError";
		this.line = line;
		this.column = column;
		this.isLexer = isLexer;
	}
};
var ExpressIdCollisionError = class extends ExpressValidationError {
	constructor(idName) {
		super(`Generated inline component ID '${idName}' collides with an existing component or variable ID.`);
		this.name = "ExpressIdCollisionError";
		this.idName = idName;
	}
};

// node_modules/@a2ui/agent/src/inference-formats/express/schema-helper.js
const COMMON_DEF_REGEX = /(?:^|\/)common_types\.json#\/(?:\$defs|definitions)\/(\w+)$/;
const LOCAL_DEF_REGEX = /^#\/(?:\$defs|definitions)\/(\w+)$/;
const COMMON_DEF_NAMES = /* @__PURE__ */ new Set([
	"ComponentCommon",
	"ComponentCommonMetadata",
	"Checkable",
	...Object.keys(V09_STANDARD_DEFS),
	...Object.keys(V10_STANDARD_DEFS)
]);
function commonDefName(ref) {
	if (typeof ref !== "string") return;
	const match = COMMON_DEF_REGEX.exec(ref);
	if (match) return match[1];
	const localMatch = LOCAL_DEF_REGEX.exec(ref);
	if (localMatch && COMMON_DEF_NAMES.has(localMatch[1])) return localMatch[1];
}
const ENVELOPE_MIXIN_NAMES = [
	"catalogId",
	"metadata",
	"accessibility",
	"checks"
];
const AT_ENVELOPE_MIXIN_KEYS = new Set(ENVELOPE_MIXIN_NAMES.map((name) => `@${name}`));
const STANDARD_CATALOG_ID_DESCRIPTION = "The catalog ID for this component, overriding any surface-level default catalogId.";
const STANDARD_METADATA_DESCRIPTION = "Optional component-level metadata for vendor extensions.";
function isStandardCatalogIdSchema(schema) {
	return Boolean(schema) && typeof schema === "object" && schema.description === STANDARD_CATALOG_ID_DESCRIPTION;
}
function isStandardMetadataSchema(schema) {
	if (!schema || typeof schema !== "object") return false;
	const s = schema;
	if (s.description === STANDARD_METADATA_DESCRIPTION) return true;
	const props = s.properties;
	if (props && typeof props === "object") {
		const ext = props.extensions;
		if (ext && typeof ext === "object" && commonDefName(ext.$ref) === "Extensions") return true;
	}
	return false;
}
function isStandardAccessibilitySchema(schema) {
	return Boolean(schema) && typeof schema === "object" && commonDefName(schema.$ref) === "AccessibilityAttributes";
}
function envelopeKey(name, atLeastV10) {
	return atLeastV10 ? `@${name}` : name;
}
function isObjectOrRefSchema(sub) {
	if (!sub || typeof sub !== "object" || Array.isArray(sub)) return false;
	const s = sub;
	return "$ref" in s || s.type === "object" || s.properties !== void 0 && typeof s.properties === "object" || "allOf" in s || "oneOf" in s || "anyOf" in s;
}
function isFlattenedAction(s) {
	if (s.type !== void 0 && s.type !== "object") return false;
	const props = s.properties && typeof s.properties === "object" && !Array.isArray(s.properties) ? s.properties : void 0;
	const reqs = Array.isArray(s.required) ? s.required : void 0;
	if (!props || !reqs) return false;
	const keys = Object.keys(props);
	if (keys.length !== 1) return false;
	const key = keys[0];
	return (key === "event" || key === "functionCall") && reqs.includes(key) && isObjectOrRefSchema(props[key]);
}
function isActionSlot(schema, helper, visited = /* @__PURE__ */ new Set()) {
	if (!schema || typeof schema !== "object" || visited.has(schema)) return false;
	visited.add(schema);
	const s = helper?.dereferenceLocalSchema(schema) ?? schema;
	if (typeof s.$ref === "string" && commonDefName(s.$ref) === "Action" || isFlattenedAction(s)) return true;
	for (const key of [
		"allOf",
		"oneOf",
		"anyOf"
	]) {
		const list = s[key];
		if (Array.isArray(list) && list.some((sub) => isActionSlot(sub, helper, visited))) return true;
	}
	return false;
}
function expectsOptionObjects(schema, helper, visited = /* @__PURE__ */ new Set()) {
	if (!schema || typeof schema !== "object" || visited.has(schema)) return false;
	visited.add(schema);
	const s = helper?.dereferenceLocalSchema(schema) ?? schema;
	if ("items" in s) {
		const itemsSchema = s.items;
		const labelValueVisited = /* @__PURE__ */ new Set();
		const hasLabelValue = (sub) => {
			if (!sub || typeof sub !== "object" || labelValueVisited.has(sub)) return false;
			labelValueVisited.add(sub);
			const subObj = helper?.dereferenceLocalSchema(sub) ?? sub;
			if (subObj.properties && typeof subObj.properties === "object" && "label" in subObj.properties && "value" in subObj.properties) return true;
			for (const k of [
				"allOf",
				"oneOf",
				"anyOf"
			]) {
				const list = subObj[k];
				if (Array.isArray(list)) {
					if (list.some(hasLabelValue)) return true;
				}
			}
			return false;
		};
		return hasLabelValue(itemsSchema);
	}
	for (const key of [
		"allOf",
		"oneOf",
		"anyOf"
	]) {
		const list = s[key];
		if (Array.isArray(list)) {
			if (list.some((sub) => expectsOptionObjects(sub, helper, visited))) return true;
		}
	}
	return false;
}
function localRef(sub) {
	if (!sub || typeof sub !== "object") return;
	const ref = sub.$ref;
	return typeof ref === "string" && ref.startsWith("#/") ? ref : void 0;
}
function standardDefsFor(protocolVersion) {
	switch (toWireProtocolVersion(protocolVersion)) {
		case "v0.9":
		case "v0.9.1": return V09_STANDARD_DEFS;
		case "1.0": return V10_STANDARD_DEFS;
		default: throw new A2uiCatalogError(`No common types for protocol version '${protocolVersion}'.`);
	}
}
function systemFunctionSchemas(defs) {
	const found = /* @__PURE__ */ new Map();
	for (const schema of Object.values(defs ?? {})) {
		if (!schema || typeof schema !== "object") continue;
		const props = schema.properties;
		const call = props && typeof props === "object" ? props["@call"] : void 0;
		const name = call && typeof call === "object" ? call.const : void 0;
		if (typeof name === "string" && name.startsWith("@")) found.set(name, schema);
	}
	return found;
}
function reservedKeysFor(protocolVersion) {
	switch (toWireProtocolVersion(protocolVersion)) {
		case "v0.9":
		case "v0.9.1": return {
			path: "path",
			call: "call"
		};
		default: return {
			path: "@path",
			call: "@call"
		};
	}
}
var CatalogSchemaHelper = class {
	constructor(catalog, protocolVersion) {
		this.componentProperties = /* @__PURE__ */ new Map();
		this.componentRequired = /* @__PURE__ */ new Map();
		this.checkRuleProperties = /* @__PURE__ */ new Map();
		this.inheritedCheckRulePropertyNames = /* @__PURE__ */ new Map();
		this.inheritedCheckRuleSchemas = /* @__PURE__ */ new Map();
		this.customEnvelopeProperties = /* @__PURE__ */ new Map();
		this.componentPropertyEnums = /* @__PURE__ */ new Map();
		this.functionProperties = /* @__PURE__ */ new Map();
		this.functionRequired = /* @__PURE__ */ new Map();
		this.systemFunctionProperties = /* @__PURE__ */ new Map();
		this.systemFunctionRequired = /* @__PURE__ */ new Map();
		this.catalog = catalog.toJson();
		try {
			this.commonTypes = { $defs: standardDefsFor(protocolVersion) };
			this.commonTypesLoaded = true;
		} catch {
			this.commonTypes = { $defs: {} };
			this.commonTypesLoaded = false;
		}
		this.keys = reservedKeysFor(protocolVersion);
		this.systemFunctions = systemFunctionSchemas(this.commonTypes.$defs);
		const rawComponents = this.catalog.components ?? {};
		const componentsMap = /* @__PURE__ */ new Map();
		for (const [name, schema] of Object.entries(rawComponents)) if (catalog.components.has(name) && schema && typeof schema === "object") componentsMap.set(name, schema);
		this.components = componentsMap;
		const rawFunctions = this.catalog.functions ?? {};
		const functionsMap = /* @__PURE__ */ new Map();
		for (const [name, schema] of Object.entries(rawFunctions)) if (catalog.functions.has(name) && schema && typeof schema === "object") functionsMap.set(name, schema);
		this.functions = functionsMap;
		this.loadMappings();
	}
	lookupCommonDef(defName) {
		const defs = this.commonTypes.$defs ?? this.commonTypes.definitions;
		return defs ? defs[defName] : void 0;
	}
	resolveJsonPointer(root, pointer) {
		if (!pointer.startsWith("#/")) return;
		const parts = pointer.slice(2).split("/");
		let current = root;
		for (const part of parts) {
			if (!current || typeof current !== "object") return;
			const unescaped = part.replace(/~1/g, "/").replace(/~0/g, "~");
			current = current[unescaped];
		}
		return current;
	}
	resolveLocalRef(sub) {
		const ref = localRef(sub);
		return ref ? this.resolveJsonPointer(this.catalog, ref) : void 0;
	}
	orderedComponentSubSchemas(schema) {
		const specific = [];
		const inherited = [];
		if (Array.isArray(schema.allOf)) for (let sub of schema.allOf) {
			if (localRef(sub)) {
				const resolved = this.resolveLocalRef(sub);
				if (resolved && typeof resolved === "object") sub = resolved;
			}
			if (!sub || typeof sub !== "object") continue;
			const subObj = sub;
			const props = subObj.properties;
			if (props && typeof props === "object" && "component" in props) specific.push(subObj);
			else inherited.push(subObj);
		}
		const expanded = [schema];
		const visited = /* @__PURE__ */ new Set([schema]);
		const expand = (node) => {
			let target = node;
			if (localRef(target)) {
				const resolved = this.resolveLocalRef(target);
				if (resolved && typeof resolved === "object") target = resolved;
			}
			if (visited.has(target)) return;
			visited.add(target);
			expanded.push(target);
			if (Array.isArray(target.allOf)) {
				for (const child of target.allOf) if (child && typeof child === "object") expand(child);
			}
		};
		for (const s of [...specific, ...inherited]) expand(s);
		return expanded;
	}
	getCheckRuleDefName(ref) {
		if (typeof ref !== "string") return;
		const commonName = commonDefName(ref);
		if (commonName) return commonName;
		if (ref.startsWith("#/$defs/")) return ref.slice(8);
		if (ref.startsWith("#/definitions/")) return ref.slice(14);
	}
	isCheckRuleArraySchema(propSchema) {
		if (!propSchema || typeof propSchema !== "object") return false;
		const s = propSchema;
		if (s.type !== "array") return false;
		const items = s.items;
		if (!items || typeof items !== "object") return false;
		return commonDefName(items.$ref) === "CheckRule";
	}
	loadMappings() {
		const findEnum = (s, visited = /* @__PURE__ */ new Set()) => {
			if (!s || typeof s !== "object" || visited.has(s)) return;
			visited.add(s);
			let obj = s;
			const visitedPointers = /* @__PURE__ */ new Set();
			let ref = localRef(obj);
			while (ref) {
				if (visitedPointers.has(ref)) break;
				visitedPointers.add(ref);
				const resolved = this.resolveJsonPointer(this.catalog, ref);
				if (resolved && typeof resolved === "object") {
					if (visited.has(resolved)) return;
					visited.add(resolved);
					obj = resolved;
					ref = localRef(obj);
				} else break;
			}
			if (Array.isArray(obj.enum)) return obj.enum;
			for (const k of [
				"oneOf",
				"anyOf",
				"allOf"
			]) {
				const list = obj[k];
				if (Array.isArray(list)) for (const subS of list) {
					const res = findEnum(subS, visited);
					if (res) return res;
				}
			}
		};
		for (const [name, schema] of this.components.entries()) {
			const props = {};
			const reqs = [];
			const subSchemas = this.orderedComponentSubSchemas(schema);
			let ownCheckProp;
			for (const subObj of subSchemas) {
				if (subObj.$ref) continue;
				if (subObj.properties && typeof subObj.properties === "object") {
					for (const [pk, pv] of Object.entries(subObj.properties)) if (this.isCheckRuleArraySchema(pv)) {
						if (pk === "@checks") {
							ownCheckProp = "checks";
							this.inheritedCheckRuleSchemas.set(name, pv);
						} else ownCheckProp = pk;
						break;
					}
				}
				if (ownCheckProp) break;
			}
			let inheritedCheckProp;
			let inheritedSchema;
			if (!ownCheckProp) for (const subObj of subSchemas) {
				if (typeof subObj.$ref !== "string") continue;
				const defName = commonDefName(subObj.$ref);
				if (defName) {
					const commonDef = this.lookupCommonDef(defName);
					if (commonDef && typeof commonDef === "object") {
						const commonObj = commonDef;
						if (commonObj.properties && typeof commonObj.properties === "object") {
							for (const [pk, pv] of Object.entries(commonObj.properties)) if (pv && typeof pv === "object") {
								const propObj = pv;
								if (propObj.type === "array" && propObj.items && typeof propObj.items === "object") {
									const itemsRef = propObj.items.$ref;
									if (this.getCheckRuleDefName(itemsRef) === "CheckRule") {
										inheritedCheckProp = pk === "@checks" ? "checks" : pk;
										inheritedSchema = propObj;
										break;
									}
								}
							}
						}
					}
				}
				if (inheritedCheckProp) break;
			}
			if (ownCheckProp) this.checkRuleProperties.set(name, ownCheckProp);
			else if (inheritedCheckProp) {
				this.checkRuleProperties.set(name, inheritedCheckProp);
				this.inheritedCheckRulePropertyNames.set(name, inheritedCheckProp);
				if (inheritedSchema) this.inheritedCheckRuleSchemas.set(name, inheritedSchema);
			}
			for (const subObj of subSchemas) {
				if (subObj.properties && typeof subObj.properties === "object") for (const [pk, pv] of Object.entries(subObj.properties)) {
					if (Object.hasOwn(props, pk)) continue;
					props[pk] = pv;
					const enumVal = findEnum(pv);
					if (enumVal) this.componentPropertyEnums.set(`${name}.${pk}`, enumVal);
				}
				if (Array.isArray(subObj.required)) {
					for (const r of subObj.required) if (!reqs.includes(r)) reqs.push(r);
				}
			}
			const isStandardCheckable = ownCheckProp === "checks" || inheritedCheckProp === "checks";
			const customEnvelope = /* @__PURE__ */ new Set();
			for (const mixinName of ENVELOPE_MIXIN_NAMES) if (Object.hasOwn(props, mixinName)) customEnvelope.add(mixinName);
			if (customEnvelope.has("checks") && this.isCheckRuleArraySchema(props.checks)) customEnvelope.delete("checks");
			if (customEnvelope.has("catalogId") && isStandardCatalogIdSchema(props.catalogId)) customEnvelope.delete("catalogId");
			if (customEnvelope.has("metadata") && isStandardMetadataSchema(props.metadata)) customEnvelope.delete("metadata");
			if (customEnvelope.has("accessibility") && isStandardAccessibilitySchema(props.accessibility)) customEnvelope.delete("accessibility");
			this.customEnvelopeProperties.set(name, customEnvelope);
			const excluded = /* @__PURE__ */ new Set([
				"component",
				"id",
				...AT_ENVELOPE_MIXIN_KEYS
			]);
			for (const mixinName of [
				"catalogId",
				"metadata",
				"accessibility"
			]) if (!customEnvelope.has(mixinName)) excluded.add(mixinName);
			if (isStandardCheckable && !customEnvelope.has("checks")) excluded.add("checks");
			const orderedKeys = [];
			for (const k of Object.keys(props)) if (!excluded.has(k)) orderedKeys.push(k);
			if (isStandardCheckable && !customEnvelope.has("checks")) orderedKeys.push("checks");
			else if (inheritedCheckProp && !customEnvelope.has(inheritedCheckProp) && !orderedKeys.includes(inheritedCheckProp)) orderedKeys.push(inheritedCheckProp);
			this.componentProperties.set(name, orderedKeys);
			this.componentRequired.set(name, reqs);
		}
		for (const [name, schema] of this.functions.entries()) {
			const [props, reqs] = this.functionSignature(schema);
			this.functionProperties.set(name, props);
			this.functionRequired.set(name, reqs);
		}
		for (const [name, schema] of this.systemFunctions.entries()) {
			const [props, reqs] = this.functionSignature(schema);
			this.systemFunctionProperties.set(name, props);
			this.systemFunctionRequired.set(name, reqs);
		}
	}
	functionSignature(schema) {
		const subSchemas = [schema];
		const localRefs = [];
		if (Array.isArray(schema.allOf)) for (const sub of schema.allOf) if (localRef(sub)) localRefs.push(sub);
		else subSchemas.push(sub);
		subSchemas.push(...localRefs);
		const props = {};
		const reqs = [];
		for (let sub of subSchemas) {
			if (!sub || typeof sub !== "object") continue;
			if (localRef(sub)) {
				const resolved = this.resolveLocalRef(sub);
				if (resolved && typeof resolved === "object") sub = resolved;
			}
			const subObj = sub;
			if (subObj.properties && typeof subObj.properties === "object") {
				const argsObj = subObj.properties.args;
				if (argsObj && typeof argsObj === "object") {
					const argsProps = argsObj.properties;
					if (argsProps && typeof argsProps === "object") Object.assign(props, argsProps);
					const argsReq = argsObj.required;
					if (Array.isArray(argsReq)) reqs.push(...argsReq);
				}
			}
		}
		return [Object.keys(props), reqs];
	}
	functionSchema(name) {
		return this.functions.get(name) ?? this.systemFunctions.get(name);
	}
	getComponentProperties(name) {
		return this.componentProperties.get(name) ?? [];
	}
	getComponentRequired(name) {
		return this.componentRequired.get(name) ?? [];
	}
	isCheckable(name) {
		return this.getCheckRuleProperty(name) !== void 0;
	}
	getCheckRuleProperty(name) {
		return this.checkRuleProperties.get(name);
	}
	getCustomEnvelopeProperties(name) {
		return this.customEnvelopeProperties.get(name) ?? /* @__PURE__ */ new Set();
	}
	getFunctionProperties(name) {
		return this.functionProperties.get(name) ?? this.systemFunctionProperties.get(name) ?? [];
	}
	getFunctionRequired(name) {
		return this.functionRequired.get(name) ?? this.systemFunctionRequired.get(name) ?? [];
	}
	getFunctionPropertySchema(fnName, propName) {
		const fnSchema = this.functionSchema(fnName);
		if (!fnSchema) return;
		const subSchemas = [fnSchema];
		const localRefs = [];
		if (Array.isArray(fnSchema.allOf)) for (const sub of fnSchema.allOf) if (localRef(sub)) localRefs.push(sub);
		else subSchemas.push(sub);
		subSchemas.push(...localRefs);
		for (let sub of subSchemas) if (sub && typeof sub === "object") {
			if (localRef(sub)) {
				const resolved = this.resolveLocalRef(sub);
				if (resolved && typeof resolved === "object") sub = resolved;
			}
			const subObj = sub;
			if (subObj.properties && typeof subObj.properties === "object") {
				const argsObj = subObj.properties.args;
				if (argsObj && typeof argsObj === "object") {
					const argsProps = argsObj.properties;
					if (argsProps && typeof argsProps === "object" && propName in argsProps) return argsProps[propName];
				}
			}
		}
	}
	getPropertyEnum(componentName, propertyName) {
		return this.componentPropertyEnums.get(`${componentName}.${propertyName}`);
	}
	getComponentDescription(name) {
		const schema = this.components.get(name);
		if (!schema) return;
		if (typeof schema.description === "string") return schema.description;
		if (Array.isArray(schema.allOf)) for (let sub of schema.allOf) {
			if (localRef(sub)) {
				const resolved = this.resolveLocalRef(sub);
				if (resolved && typeof resolved === "object") sub = resolved;
			}
			if (sub && typeof sub === "object" && typeof sub.description === "string") return sub.description;
		}
	}
	getFunctionDescription(name) {
		const schema = this.functionSchema(name);
		if (!schema) return;
		return typeof schema.description === "string" ? schema.description : void 0;
	}
	getPropertySchema(componentName, propertyName) {
		const schema = this.components.get(componentName);
		if (!schema) return;
		for (const subObj of this.orderedComponentSubSchemas(schema)) if (subObj.properties && typeof subObj.properties === "object") {
			const props = subObj.properties;
			const lookupKey = propertyName in props ? propertyName : propertyName === "checks" && "@checks" in props ? "@checks" : void 0;
			if (lookupKey !== void 0) return this.dereferenceLocalSchema(props[lookupKey]);
		}
	}
	dereferenceLocalSchema(schema) {
		if (!schema || typeof schema !== "object" || Array.isArray(schema)) return;
		const current = schema;
		const visitedPointers = /* @__PURE__ */ new Set();
		let ref = localRef(current);
		let merged = current;
		while (ref) {
			if (visitedPointers.has(ref)) break;
			visitedPointers.add(ref);
			const resolved = this.resolveJsonPointer(this.catalog, ref);
			if (resolved && typeof resolved === "object" && !Array.isArray(resolved)) {
				const { $ref: consumedLocalRef, ...overrides } = merged;
				merged = {
					...resolved,
					...overrides
				};
				if (merged.$ref === void 0 && consumedLocalRef !== void 0 && commonDefName(consumedLocalRef) !== void 0) merged.$ref = consumedLocalRef;
				ref = localRef(resolved);
			} else break;
		}
		return merged;
	}
	getCheckRulePropertySchema(componentName) {
		const propName = this.getCheckRuleProperty(componentName);
		if (!propName) return;
		const own = this.getPropertySchema(componentName, propName);
		if (own) return own;
		return this.inheritedCheckRuleSchemas.get(componentName);
	}
	admitsPath(schema) {
		const visited = /* @__PURE__ */ new Set();
		const check = (s, inCommonTypes) => {
			if (!s || typeof s !== "object") return false;
			if (visited.has(s)) return false;
			visited.add(s);
			const obj = s;
			if ((obj.type === void 0 || obj.type === "object") && obj.properties && typeof obj.properties === "object") {
				const props = obj.properties;
				const keys = Object.keys(props);
				const reqs = Array.isArray(obj.required) ? obj.required : void 0;
				if (keys.length === 1 && keys[0] === this.keys.path && reqs?.includes(this.keys.path)) return true;
				if (inCommonTypes && keys.length === 2 && "componentId" in props && "path" in props && reqs?.includes("componentId") && reqs?.includes("path")) return true;
			}
			if (typeof obj.$ref === "string") {
				const ref = obj.$ref;
				const defName = commonDefName(ref);
				if (defName) {
					const resolved = this.lookupCommonDef(defName);
					if (resolved && check(resolved, true)) return true;
				} else if (inCommonTypes && (ref.startsWith("#/$defs/") || ref.startsWith("#/definitions/"))) {
					const name = ref.startsWith("#/$defs/") ? ref.slice(8) : ref.slice(14);
					const resolved = this.lookupCommonDef(name);
					if (resolved && check(resolved, true)) return true;
				} else if (ref.startsWith("#/")) {
					const resolved = this.resolveJsonPointer(this.catalog, ref);
					if (resolved && check(resolved, false)) return true;
				}
			}
			for (const key of [
				"allOf",
				"oneOf",
				"anyOf"
			]) {
				const list = obj[key];
				if (Array.isArray(list)) {
					for (const sub of list) if (check(sub, inCommonTypes)) return true;
				}
			}
			return false;
		};
		return check(schema, false);
	}
	acceptsNumber(schema) {
		const visited = /* @__PURE__ */ new Set();
		const check = (s, inCommonTypes) => {
			if (!s || typeof s !== "object") return false;
			if (visited.has(s)) return false;
			visited.add(s);
			const obj = s;
			const type = obj.type;
			if (type === "number" || type === "integer") return true;
			if (Array.isArray(type) && (type.includes("number") || type.includes("integer"))) return true;
			if (typeof obj.const === "number") return true;
			if (Array.isArray(obj.enum) && obj.enum.some((v) => typeof v === "number")) return true;
			if (typeof obj.$ref === "string") {
				const ref = obj.$ref;
				const defName = commonDefName(ref);
				if (defName) {
					const resolved = this.lookupCommonDef(defName);
					if (!resolved) return true;
					if (check(resolved, true)) return true;
				} else if (inCommonTypes && (ref.startsWith("#/$defs/") || ref.startsWith("#/definitions/"))) {
					const name = ref.startsWith("#/$defs/") ? ref.slice(8) : ref.slice(14);
					const resolved = this.lookupCommonDef(name);
					if (!resolved) return true;
					if (check(resolved, true)) return true;
				} else if (ref.startsWith("#/")) {
					const resolved = this.resolveJsonPointer(this.catalog, ref);
					if (!resolved) return true;
					if (check(resolved, false)) return true;
				} else if (ref.startsWith("catalog.json#/")) {
					const resolved = this.resolveJsonPointer(this.catalog, ref.slice(12));
					if (!resolved) return true;
					if (check(resolved, false)) return true;
				} else return true;
			}
			for (const key of [
				"allOf",
				"oneOf",
				"anyOf"
			]) {
				const list = obj[key];
				if (Array.isArray(list)) {
					for (const sub of list) if (check(sub, inCommonTypes)) return true;
				}
			}
			if (![
				"type",
				"const",
				"enum",
				"$ref",
				"allOf",
				"oneOf",
				"anyOf",
				"properties",
				"items",
				"prefixItems",
				"not"
			].some((k) => k in obj)) return true;
			return false;
		};
		return check(schema, false);
	}
	resolveItemSchema(schema) {
		return this.resolveAt(schema, void 0);
	}
	resolvePropertySchema(schema, name) {
		return this.resolveAt(schema, name);
	}
	resolveAt(schema, property) {
		const visited = /* @__PURE__ */ new Set();
		const resolve = (s, inCommonTypes) => {
			if (!s || typeof s !== "object") return;
			if (visited.has(s)) return;
			visited.add(s);
			const obj = s;
			if (property === void 0) {
				if (obj.items && typeof obj.items === "object") return obj.items;
			} else {
				if (obj.properties && typeof obj.properties === "object") {
					const props = obj.properties;
					const declared = Object.hasOwn(props, property) ? props[property] : void 0;
					if (declared && typeof declared === "object") return declared;
				}
				if (obj.additionalProperties && typeof obj.additionalProperties === "object") return obj.additionalProperties;
			}
			if (typeof obj.$ref === "string") {
				const ref = obj.$ref;
				const defName = commonDefName(ref);
				if (defName) {
					const target = this.lookupCommonDef(defName);
					const found = resolve(target, true);
					if (found) return found;
				} else if (inCommonTypes && (ref.startsWith("#/$defs/") || ref.startsWith("#/definitions/"))) {
					const name = ref.startsWith("#/$defs/") ? ref.slice(8) : ref.slice(14);
					const target = this.lookupCommonDef(name);
					const found = resolve(target, true);
					if (found) return found;
				} else if (ref.startsWith("#/")) {
					const target = this.resolveJsonPointer(this.catalog, ref);
					const found = resolve(target, false);
					if (found) return found;
				}
			}
			for (const k of [
				"allOf",
				"oneOf",
				"anyOf"
			]) {
				const list = obj[k];
				if (Array.isArray(list)) for (const sub of list) {
					const found = resolve(sub, inCommonTypes);
					if (found) return found;
				}
			}
		};
		return resolve(schema, false);
	}
};

// node_modules/@a2ui/agent/src/inference-formats/express/catalogs.js
function toCatalogList(catalogs) {
	const list = Array.isArray(catalogs) ? catalogs : [catalogs];
	if (list.length === 0) throw new A2uiCatalogError("Express requires at least one catalog.");
	return list;
}
function versionLine(version) {
	return version.split(".").slice(0, 2).join(".");
}
function checkMixedCatalogs(catalogs) {
	if (catalogs.length === 0) throw new A2uiCatalogError("Express requires at least one catalog.");
	const version = toWireProtocolVersion(catalogs[0].protocolVersion);
	const line = versionLine(version);
	const seenIds = /* @__PURE__ */ new Set();
	for (const catalog of catalogs) {
		if (seenIds.has(catalog.id)) throw new A2uiCatalogError(`Duplicate catalog ID: '${catalog.id}'`);
		seenIds.add(catalog.id);
		const other = toWireProtocolVersion(catalog.protocolVersion);
		if (versionLine(other) !== line) throw new A2uiCatalogError(`Express catalogs must share one protocol version, but '${catalogs[0].id}' is '${version}' and '${catalog.id}' is '${other}'.`);
	}
	if (catalogs.length > 1 && compareSemVer(line, "1.0.0") < 0) throw new A2uiCatalogError(`Several catalogs need A2UI v1.0 or later, where components and function calls carry their own catalogId, but got '${line}'.`);
	return version;
}
function resolveExpressVersion(catalogs, requested) {
	const version = checkMixedCatalogs(catalogs);
	if (!requested) return version;
	const target = toWireProtocolVersion(requested);
	if (versionLine(target) !== versionLine(version)) throw new A2uiCatalogError(`Requested protocol version '${requested}' does not match catalog version '${version}'`);
	return target;
}
function surfaceCatalogId(catalogs) {
	return catalogs.length === 1 ? catalogs[0].id : void 0;
}
function catalogsDefining(helpers, kind, name) {
	const result = [];
	for (const [cid, helper] of helpers.entries()) if ((kind === "component" ? helper.components : helper.functions).has(name)) result.push(cid);
	return result;
}
function buildSchemaHelpers(catalogs, version) {
	return new Map(catalogs.map((catalog) => [catalog.id, new CatalogSchemaHelper(catalog, version)]));
}
function unknownCatalogError(target, catalogId, catalogs) {
	const active = catalogs.map((c) => `'${c.id}'`).join(", ");
	return new ExpressValidationError(`${target} targets unknown catalog '${catalogId}'. Active catalogs: ${active}.`);
}
function unknownSymbolError(kind, name, catalogId, helpers) {
	const defining = catalogsDefining(helpers, kind, name);
	if (defining.length === 0) return kind === "component" ? new ExpressUnknownComponentError(name) : new ExpressUnknownFunctionError(name);
	return new ExpressValidationError(`${kind === "component" ? "Component" : "Function"} '${name}' is not in catalog '${catalogId}'. It is defined in: ${defining.map((c) => `'${c}'`).join(", ")}.`);
}

// node_modules/antlr4ng/dist/index.mjs
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", {
	value,
	configurable: true
});
var IntStream;
((IntStream2) => {
	IntStream2.EOF = -1;
	IntStream2.UNKNOWN_SOURCE_NAME = "<unknown>";
})(IntStream || (IntStream = {}));
var Token;
((Token2) => {
	Token2.INVALID_TYPE = 0;
	Token2.EPSILON = -2;
	Token2.MIN_USER_TOKEN_TYPE = 1;
	Token2.EOF = IntStream.EOF;
	Token2.DEFAULT_CHANNEL = 0;
	Token2.HIDDEN_CHANNEL = 1;
	Token2.MIN_USER_CHANNEL_VALUE = 2;
})(Token || (Token = {}));
var isToken = /* @__PURE__ */ __name((candidate) => {
	const token = candidate;
	return token.tokenSource !== void 0 && token.channel !== void 0;
}, "isToken");
var BitSet = class {
	static {
		__name(this, "BitSet");
	}
	data;
	constructor(data) {
		if (data) this.data = new Uint32Array(data.map((value) => {
			return value >>> 0;
		}));
		else this.data = /* @__PURE__ */ new Uint32Array(1);
	}
	[Symbol.iterator]() {
		const length = this.data.length;
		let currentIndex = 0;
		let currentWord = this.data[currentIndex];
		const words = this.data;
		return {
			[Symbol.iterator]() {
				return this;
			},
			next: /* @__PURE__ */ __name(() => {
				while (currentIndex < length) if (currentWord !== 0) {
					const t = currentWord & -currentWord;
					const value = (currentIndex << 5) + this.bitCount(t - 1);
					currentWord ^= t;
					return {
						done: false,
						value
					};
				} else {
					currentIndex++;
					if (currentIndex < length) currentWord = words[currentIndex];
				}
				return {
					done: true,
					value: void 0
				};
			}, "next")
		};
	}
	clear(index) {
		if (index === void 0) this.data = /* @__PURE__ */ new Uint32Array();
		else {
			this.resize(index);
			this.data[index >>> 5] &= ~(1 << index);
		}
	}
	or(set) {
		const minCount = Math.min(this.data.length, set.data.length);
		for (let k = 0; k < minCount; ++k) this.data[k] |= set.data[k];
		if (this.data.length < set.data.length) {
			this.resize((set.data.length << 5) - 1);
			const c = set.data.length;
			for (let k = minCount; k < c; ++k) this.data[k] = set.data[k];
		}
	}
	get(index) {
		if (index < 0) throw new RangeError("index cannot be negative");
		const slot = index >>> 5;
		if (slot >= this.data.length) return false;
		return (this.data[slot] & 1 << index % 32) !== 0;
	}
	get length() {
		let result = 0;
		const c = this.data.length;
		const w = this.data;
		for (let i = 0; i < c; i++) result += this.bitCount(w[i]);
		return result;
	}
	values() {
		const result = new Array(this.length);
		let pos = 0;
		const length = this.data.length;
		for (let k = 0; k < length; ++k) {
			let w = this.data[k];
			while (w !== 0) {
				const t = w & -w;
				result[pos++] = (k << 5) + this.bitCount(t - 1);
				w ^= t;
			}
		}
		return result;
	}
	nextSetBit(fromIndex) {
		if (fromIndex < 0) throw new RangeError("index cannot be negative");
		for (const index of this) if (index >= fromIndex) return index;
	}
	set(index) {
		if (index < 0) throw new RangeError("index cannot be negative");
		this.resize(index);
		this.data[index >>> 5] |= 1 << index % 32;
	}
	toString() {
		return "{" + this.values().join(", ") + "}";
	}
	resize(index) {
		const count = index + 32 >>> 5;
		if (count <= this.data.length) return;
		const data = new Uint32Array(count);
		data.set(this.data);
		data.fill(0, this.data.length);
		this.data = data;
	}
	bitCount(v) {
		v = v - (v >> 1 & 0x55555555);
		v = (v & 858993459) + (v >> 2 & 858993459);
		v = v + (v >> 4) & 0xf0f0f0f;
		v = v + (v >> 8);
		v = v + (v >> 16);
		return v & 63;
	}
};
var c1 = 0xcc9e2d51;
var c2 = 461845907;
var r1 = 15;
var r2 = 13;
var m = 5;
var n = 0xe6546b64;
var MurmurHash = class _MurmurHash {
	static {
		__name(this, "MurmurHash");
	}
	static defaultSeed = 701;
	constructor() {}
	static initialize(seed = _MurmurHash.defaultSeed) {
		return seed;
	}
	static updateFromComparable(hash, value) {
		return this.update(hash, value?.hashCode() ?? 0);
	}
	static update(hash, value) {
		value = Math.imul(value, c1);
		value = value << r1 | value >>> 32 - r1;
		value = Math.imul(value, c2);
		hash = hash ^ value;
		hash = hash << r2 | hash >>> 32 - r2;
		hash = Math.imul(hash, m) + n;
		return hash;
	}
	static finish(hash, entryCount) {
		hash ^= entryCount * 4;
		hash ^= hash >>> 16;
		hash = Math.imul(hash, 0x85ebca6b);
		hash ^= hash >>> 13;
		hash = Math.imul(hash, 0xc2b2ae35);
		hash ^= hash >>> 16;
		return hash;
	}
	static hashCode(value, seed) {
		return _MurmurHash.finish(_MurmurHash.update(seed ?? _MurmurHash.defaultSeed, value), 1);
	}
};
var ObjectEqualityComparator = class _ObjectEqualityComparator {
	static {
		__name(this, "ObjectEqualityComparator");
	}
	static instance = new _ObjectEqualityComparator();
	hashCode(obj) {
		if (obj == null) return 0;
		return obj.hashCode();
	}
	equals(a, b) {
		if (a == null) return b == null;
		return a.equals(b);
	}
};
var DefaultEqualityComparator = class _DefaultEqualityComparator {
	static {
		__name(this, "DefaultEqualityComparator");
	}
	static instance = new _DefaultEqualityComparator();
	hashCode(obj) {
		if (obj == null) return 0;
		return ObjectEqualityComparator.instance.hashCode(obj);
	}
	equals(a, b) {
		if (a == null) return b == null;
		if (typeof a === "string" || typeof a === "number") return a === b;
		return ObjectEqualityComparator.instance.equals(a, b);
	}
};
var HashSet = class _HashSet {
	static {
		__name(this, "HashSet");
	}
	static defaultLoadFactor = .75;
	static initialCapacity = 16;
	comparator;
	buckets;
	threshold;
	itemCount = 0;
	constructor(comparatorOrSet, initialCapacity = _HashSet.initialCapacity) {
		if (comparatorOrSet instanceof _HashSet) {
			this.comparator = comparatorOrSet.comparator;
			this.buckets = comparatorOrSet.buckets.slice(0);
			for (let i = 0; i < this.buckets.length; i++) {
				const bucket = this.buckets[i];
				if (bucket) this.buckets[i] = bucket.slice(0);
			}
			this.itemCount = comparatorOrSet.itemCount;
			this.threshold = comparatorOrSet.threshold;
		} else {
			this.comparator = comparatorOrSet ?? DefaultEqualityComparator.instance;
			this.buckets = this.createBuckets(initialCapacity);
			this.threshold = Math.floor(_HashSet.initialCapacity * _HashSet.defaultLoadFactor);
		}
	}
	getOrAdd(o) {
		if (this.itemCount > this.threshold) this.expand();
		const b = this.getBucket(o);
		let bucket = this.buckets[b];
		if (!bucket) {
			bucket = [o];
			this.buckets[b] = bucket;
			++this.itemCount;
			return o;
		}
		for (const existing of bucket) if (this.comparator.equals(existing, o)) return existing;
		bucket.push(o);
		++this.itemCount;
		return o;
	}
	get(o) {
		if (o == null) return o;
		const b = this.getBucket(o);
		const bucket = this.buckets[b];
		if (!bucket) return;
		for (const e of bucket) if (this.comparator.equals(e, o)) return e;
	}
	remove(o) {
		if (o == null) return false;
		const b = this.getBucket(o);
		const bucket = this.buckets[b];
		if (!bucket) return false;
		for (let i = 0; i < bucket.length; i++) {
			const existing = bucket[i];
			if (this.comparator.equals(existing, o)) {
				bucket.splice(i, 1);
				--this.itemCount;
				return true;
			}
		}
		return false;
	}
	hashCode() {
		let hash = MurmurHash.initialize();
		for (const bucket of this.buckets) {
			if (bucket == null) continue;
			for (const o of bucket) {
				if (o == null) break;
				hash = MurmurHash.update(hash, this.comparator.hashCode(o));
			}
		}
		hash = MurmurHash.finish(hash, this.size);
		return hash;
	}
	equals(o) {
		if (o === this) return true;
		if (!(o instanceof _HashSet)) return false;
		if (o.size !== this.size) return false;
		return this.containsAll(o);
	}
	add(t) {
		return this.getOrAdd(t) === t;
	}
	contains(o) {
		return this.containsFast(o);
	}
	containsFast(obj) {
		if (obj == null) return false;
		return this.get(obj) !== void 0;
	}
	*[Symbol.iterator]() {
		yield* this.toArray();
	}
	toArray() {
		const a = new Array(this.size);
		let i = 0;
		for (const bucket of this.buckets) {
			if (bucket == null) continue;
			for (const o of bucket) {
				if (o == null) break;
				a[i++] = o;
			}
		}
		return a;
	}
	containsAll(collection) {
		if (collection instanceof _HashSet) for (const bucket of collection.buckets) {
			if (bucket == null) continue;
			for (const o of bucket) {
				if (o == null) break;
				if (!this.containsFast(o)) return false;
			}
		}
		else for (const o of collection) if (!this.containsFast(o)) return false;
		return true;
	}
	addAll(c) {
		let changed = false;
		for (const o of c) if (this.getOrAdd(o) !== o) changed = true;
		return changed;
	}
	clear() {
		this.buckets = this.createBuckets(_HashSet.initialCapacity);
		this.itemCount = 0;
		this.threshold = Math.floor(_HashSet.initialCapacity * _HashSet.defaultLoadFactor);
	}
	toString() {
		if (this.size === 0) return "{}";
		let buf = "{";
		let first = true;
		for (const bucket of this.buckets) {
			if (bucket == null) continue;
			for (const o of bucket) {
				if (o == null) break;
				if (first) first = false;
				else buf += ", ";
				buf += o.toString();
			}
		}
		buf += "}";
		return buf;
	}
	toTableString() {
		let buf = "";
		for (const bucket of this.buckets) {
			if (bucket == null) {
				buf += "null\n";
				continue;
			}
			buf += "[";
			let first = true;
			for (const o of bucket) {
				if (first) first = false;
				else buf += " ";
				if (o == null) buf += "_";
				else buf += o.toString();
			}
			buf += "]\n";
		}
		return buf;
	}
	getBucket(o) {
		return this.comparator.hashCode(o) & this.buckets.length - 1;
	}
	expand() {
		const old = this.buckets;
		const newCapacity = this.buckets.length * 2;
		const newTable = this.createBuckets(newCapacity);
		this.buckets = newTable;
		this.threshold = Math.floor(newCapacity * _HashSet.defaultLoadFactor);
		for (const bucket of old) {
			if (!bucket) continue;
			for (const o of bucket) {
				const b = this.getBucket(o);
				let newBucket = this.buckets[b];
				if (!newBucket) {
					newBucket = [];
					this.buckets[b] = newBucket;
				}
				newBucket.push(o);
			}
		}
	}
	get size() {
		return this.itemCount;
	}
	get isEmpty() {
		return this.itemCount === 0;
	}
	createBuckets(capacity) {
		return new Array(capacity);
	}
};
var Interval = class _Interval {
	static {
		__name(this, "Interval");
	}
	static INVALID_INTERVAL = new _Interval(-1, -2);
	static INTERVAL_POOL_MAX_VALUE = 1e3;
	static cache = [];
	start;
	stop;
	cachedHashCode;
	constructor(start, stop) {
		this.start = start;
		this.stop = stop;
		this.cachedHashCode = Math.imul(651 + start, 31) + stop;
	}
	static of(a, b) {
		if (a !== b || a < 0 || a > _Interval.INTERVAL_POOL_MAX_VALUE) return new _Interval(a, b);
		if (!_Interval.cache[a]) _Interval.cache[a] = new _Interval(a, a);
		return _Interval.cache[a];
	}
	equals(o) {
		return this.start === o.start && this.stop === o.stop;
	}
	hashCode() {
		return this.cachedHashCode;
	}
	startsBeforeDisjoint(other) {
		return this.start < other.start && this.stop < other.start;
	}
	startsBeforeNonDisjoint(other) {
		return this.start <= other.start && this.stop >= other.start;
	}
	startsAfter(other) {
		return this.start > other.start;
	}
	startsAfterDisjoint(other) {
		return this.start > other.stop;
	}
	startsAfterNonDisjoint(other) {
		return this.start > other.start && this.start <= other.stop;
	}
	disjoint(other) {
		return this.startsBeforeDisjoint(other) || this.startsAfterDisjoint(other);
	}
	adjacent(other) {
		return this.start === other.stop + 1 || this.stop === other.start - 1;
	}
	properlyContains(other) {
		return other.start >= this.start && other.stop <= this.stop;
	}
	union(other) {
		return _Interval.of(Math.min(this.start, other.start), Math.max(this.stop, other.stop));
	}
	intersection(other) {
		return _Interval.of(Math.max(this.start, other.start), Math.min(this.stop, other.stop));
	}
	differenceNotProperlyContained(other) {
		let diff = null;
		if (other.startsBeforeNonDisjoint(this)) diff = _Interval.of(Math.max(this.start, other.stop + 1), this.stop);
		else if (other.startsAfterNonDisjoint(this)) diff = _Interval.of(this.start, other.start - 1);
		return diff;
	}
	toString() {
		return `${this.start}..${this.stop}`;
	}
	get length() {
		if (this.stop < this.start) return 0;
		return this.stop - this.start + 1;
	}
};
var Vocabulary = class _Vocabulary {
	static {
		__name(this, "Vocabulary");
	}
	static EMPTY_NAMES = [];
	static EMPTY_VOCABULARY = new _Vocabulary(_Vocabulary.EMPTY_NAMES, _Vocabulary.EMPTY_NAMES, _Vocabulary.EMPTY_NAMES);
	maxTokenType;
	literalNames;
	symbolicNames;
	displayNames;
	constructor(literalNames, symbolicNames, displayNames) {
		this.literalNames = literalNames ?? _Vocabulary.EMPTY_NAMES;
		this.symbolicNames = symbolicNames ?? _Vocabulary.EMPTY_NAMES;
		this.displayNames = displayNames ?? _Vocabulary.EMPTY_NAMES;
		this.maxTokenType = Math.max(this.displayNames.length, Math.max(this.literalNames.length, this.symbolicNames.length)) - 1;
	}
	static fromTokenNames(tokenNames) {
		if (tokenNames == null || tokenNames.length === 0) return _Vocabulary.EMPTY_VOCABULARY;
		const literalNames = [...tokenNames];
		const symbolicNames = [...tokenNames];
		for (let i = 0; i < tokenNames.length; i++) {
			const tokenName = tokenNames[i];
			if (tokenName == null) continue;
			if (tokenName.length > 0) {
				const firstChar = tokenName.codePointAt(0);
				if (firstChar === 39) {
					symbolicNames[i] = null;
					continue;
				} else if (firstChar >= 65 && firstChar <= 90) {
					literalNames[i] = null;
					continue;
				}
			}
			literalNames[i] = null;
			symbolicNames[i] = null;
		}
		return new _Vocabulary(literalNames, symbolicNames, tokenNames);
	}
	getMaxTokenType() {
		return this.maxTokenType;
	}
	getLiteralName(tokenType) {
		if (tokenType >= 0 && tokenType < this.literalNames.length) return this.literalNames[tokenType];
		return null;
	}
	getSymbolicName(tokenType) {
		if (tokenType >= 0 && tokenType < this.symbolicNames.length) return this.symbolicNames[tokenType];
		if (tokenType === Token.EOF) return "EOF";
		return null;
	}
	getDisplayName(tokenType) {
		if (tokenType >= 0 && tokenType < this.displayNames.length) {
			const displayName = this.displayNames[tokenType];
			if (displayName != null) return displayName;
		}
		const literalName = this.getLiteralName(tokenType);
		if (literalName != null) return literalName;
		const symbolicName = this.getSymbolicName(tokenType);
		if (symbolicName != null) return symbolicName;
		return `${tokenType}`;
	}
	getLiteralNames() {
		return this.literalNames;
	}
	getSymbolicNames() {
		return this.symbolicNames;
	}
	getDisplayNames() {
		return this.displayNames;
	}
};
var IntervalSet = class _IntervalSet {
	static {
		__name(this, "IntervalSet");
	}
	intervals = [];
	cachedHashCode;
	constructor(set) {
		if (set) {
			if (Array.isArray(set)) for (const el of set) this.addOne(el);
			else this.addSet(set);
		}
	}
	static of(a, b) {
		const s = new _IntervalSet();
		s.addRange(a, b);
		return s;
	}
	static or(sets) {
		const result = new _IntervalSet();
		for (const set of sets) result.addSet(set);
		return result;
	}
	[Symbol.iterator]() {
		return this.intervals[Symbol.iterator]();
	}
	get(index) {
		return this.intervals[index];
	}
	get minElement() {
		if (this.intervals.length === 0) return Token.INVALID_TYPE;
		return this.intervals[0].start;
	}
	get maxElement() {
		if (this.intervals.length === 0) return Token.INVALID_TYPE;
		return this.intervals[this.intervals.length - 1].stop;
	}
	clear() {
		this.cachedHashCode = void 0;
		this.intervals = [];
	}
	addOne(v) {
		this.addInterval(new Interval(v, v));
	}
	addRange(l, h) {
		this.addInterval(new Interval(l, h));
	}
	addInterval(addition) {
		this.cachedHashCode = void 0;
		if (this.intervals.length === 0) this.intervals.push(addition);
		else {
			for (let pos = 0; pos < this.intervals.length; pos++) {
				const existing = this.intervals[pos];
				if (addition.equals(existing)) return;
				if (addition.adjacent(existing) || !addition.disjoint(existing)) {
					const bigger = addition.union(existing);
					this.intervals[pos] = bigger;
					for (let sub = pos + 1; sub < this.intervals.length;) {
						const next = this.intervals[sub];
						if (!bigger.adjacent(next) && bigger.disjoint(next)) break;
						this.intervals.splice(sub, 1);
						this.intervals[pos] = bigger.union(next);
					}
					return;
				}
				if (addition.startsBeforeDisjoint(existing)) {
					this.intervals.splice(pos, 0, addition);
					return;
				}
			}
			this.intervals.push(addition);
		}
	}
	addSet(other) {
		other.intervals.forEach((toAdd) => {
			return this.addInterval(toAdd);
		}, this);
		return this;
	}
	complementWithVocabulary(vocabulary) {
		const result = new _IntervalSet();
		if (!vocabulary) return result;
		if (vocabulary.length === 0) return result;
		result.addSet(vocabulary);
		return result.subtract(this);
	}
	complement(minElement, maxElement) {
		const result = new _IntervalSet();
		result.addInterval(new Interval(minElement, maxElement));
		return result.subtract(this);
	}
	or(sets) {
		const result = new _IntervalSet();
		result.addSet(this);
		sets.forEach((set) => {
			return result.addSet(set);
		});
		return result;
	}
	and(other) {
		if (other.length === 0) return new _IntervalSet();
		const myIntervals = this.intervals;
		const theirIntervals = other.intervals;
		let intersection;
		const mySize = myIntervals.length;
		const theirSize = theirIntervals.length;
		let i = 0;
		let j = 0;
		while (i < mySize && j < theirSize) {
			const mine = myIntervals[i];
			const theirs = theirIntervals[j];
			if (mine.startsBeforeDisjoint(theirs)) i++;
			else if (theirs.startsBeforeDisjoint(mine)) j++;
			else if (mine.properlyContains(theirs)) {
				if (!intersection) intersection = new _IntervalSet();
				intersection.addInterval(mine.intersection(theirs));
				j++;
			} else if (theirs.properlyContains(mine)) {
				if (!intersection) intersection = new _IntervalSet();
				intersection.addInterval(mine.intersection(theirs));
				i++;
			} else if (!mine.disjoint(theirs)) {
				if (!intersection) intersection = new _IntervalSet();
				intersection.addInterval(mine.intersection(theirs));
				if (mine.startsAfterNonDisjoint(theirs)) j++;
				else if (theirs.startsAfterNonDisjoint(mine)) i++;
			}
		}
		if (!intersection) return new _IntervalSet();
		return intersection;
	}
	subtract(other) {
		if (this.length === 0) return new _IntervalSet();
		const result = new _IntervalSet(this);
		if (other.length === 0) return result;
		let resultI = 0;
		let rightI = 0;
		while (resultI < result.intervals.length && rightI < other.intervals.length) {
			const resultInterval = result.intervals[resultI];
			const rightInterval = other.intervals[rightI];
			if (rightInterval.stop < resultInterval.start) {
				rightI++;
				continue;
			}
			if (rightInterval.start > resultInterval.stop) {
				resultI++;
				continue;
			}
			let beforeCurrent;
			let afterCurrent;
			if (rightInterval.start > resultInterval.start) beforeCurrent = new Interval(resultInterval.start, rightInterval.start - 1);
			if (rightInterval.stop < resultInterval.stop) afterCurrent = new Interval(rightInterval.stop + 1, resultInterval.stop);
			if (beforeCurrent) {
				if (afterCurrent) {
					result.intervals[resultI] = beforeCurrent;
					result.intervals.splice(resultI + 1, 0, afterCurrent);
					resultI++;
					rightI++;
				} else {
					result.intervals[resultI] = beforeCurrent;
					resultI++;
				}
			} else if (afterCurrent) {
				result.intervals[resultI] = afterCurrent;
				rightI++;
			} else result.intervals.splice(resultI, 1);
		}
		return result;
	}
	contains(el) {
		const n2 = this.intervals.length;
		let l = 0;
		let r = n2 - 1;
		while (l <= r) {
			const m2 = Math.floor((l + r) / 2);
			const interval = this.intervals[m2];
			if (interval.stop < el) l = m2 + 1;
			else if (interval.start > el) r = m2 - 1;
			else return true;
		}
		return false;
	}
	removeRange(toRemove) {
		this.cachedHashCode = void 0;
		if (toRemove.start === toRemove.stop) this.removeOne(toRemove.start);
		else if (this.intervals !== null) {
			let pos = 0;
			for (const existing of this.intervals) {
				if (toRemove.stop <= existing.start) return;
				else if (toRemove.start > existing.start && toRemove.stop < existing.stop) {
					this.intervals[pos] = new Interval(existing.start, toRemove.start);
					const x = new Interval(toRemove.stop, existing.stop);
					this.intervals.splice(pos, 0, x);
					return;
				} else if (toRemove.start <= existing.start && toRemove.stop >= existing.stop) {
					this.intervals.splice(pos, 1);
					pos = pos - 1;
				} else if (toRemove.start < existing.stop) this.intervals[pos] = new Interval(existing.start, toRemove.start);
				else if (toRemove.stop < existing.stop) this.intervals[pos] = new Interval(toRemove.stop, existing.stop);
				pos += 1;
			}
		}
	}
	removeOne(value) {
		this.cachedHashCode = void 0;
		for (let i = 0; i < this.intervals.length; i++) {
			const existing = this.intervals[i];
			if (value < existing.start) return;
			else if (value === existing.start && value === existing.stop) {
				this.intervals.splice(i, 1);
				return;
			} else if (value === existing.start) {
				this.intervals[i] = new Interval(existing.start + 1, existing.stop);
				return;
			} else if (value === existing.stop) {
				this.intervals[i] = new Interval(existing.start, existing.stop - 1);
				return;
			} else if (value < existing.stop) {
				const replace = new Interval(existing.start, value - 1);
				this.intervals[i] = new Interval(value + 1, existing.stop);
				this.intervals.splice(i, 0, replace);
				return;
			}
		}
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			for (const interval of this.intervals) {
				hash = MurmurHash.update(hash, interval.start);
				hash = MurmurHash.update(hash, interval.stop);
			}
			this.cachedHashCode = MurmurHash.finish(hash, this.intervals.length * 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (this.intervals.length !== other.intervals.length) return false;
		for (let i = 0; i < this.intervals.length; i++) if (!this.intervals[i].equals(other.intervals[i])) return false;
		return true;
	}
	toString(elementsAreChar) {
		if (this.intervals.length === 0) return "{}";
		let result = "";
		if (this.length > 1) result += "{";
		for (let i = 0; i < this.intervals.length; ++i) {
			const interval = this.intervals[i];
			const start = interval.start;
			const stop = interval.stop;
			if (start === stop) {
				if (start === Token.EOF) result += "<EOF>";
				else if (elementsAreChar) result += "'" + String.fromCodePoint(start) + "'";
				else result += start;
			} else if (elementsAreChar) result += "'" + String.fromCodePoint(start) + "'..'" + String.fromCodePoint(stop) + "'";
			else result += start + ".." + stop;
			if (i < this.intervals.length - 1) result += ", ";
		}
		if (this.length > 1) result += "}";
		return result;
	}
	toStringWithVocabulary(vocabulary) {
		if (this.intervals.length === 0) return "{}";
		let result = "";
		if (this.length > 1) result += "{";
		for (let i = 0; i < this.intervals.length; ++i) {
			const interval = this.intervals[i];
			const start = interval.start;
			const stop = interval.stop;
			if (start === stop) {
				if (start === Token.EOF) result += "<EOF>";
				else result += this.elementName(vocabulary, start);
			} else for (let i2 = start; i2 <= stop; ++i2) {
				if (i2 > start) result += ", ";
				result += this.elementName(vocabulary, i2);
			}
			if (i < this.intervals.length - 1) result += ", ";
		}
		if (this.length > 1) result += "}";
		return result;
	}
	toStringWithRuleNames(ruleNames) {
		if (this.intervals.length === 0) return "{}";
		let result = "";
		if (this.length > 1) result += "{";
		const vocabulary = Vocabulary.fromTokenNames(ruleNames);
		for (let i = 0; i < this.intervals.length; ++i) {
			const interval = this.intervals[i];
			const start = interval.start;
			const stop = interval.stop;
			if (start === stop) {
				if (start === Token.EOF) result += "<EOF>";
				else result += this.elementName(vocabulary, start);
			} else for (let i2 = start; i2 <= stop; ++i2) {
				if (i2 > start) result += ", ";
				result += this.elementName(vocabulary, i2);
			}
			if (i < this.intervals.length - 1) result += ", ";
		}
		if (this.length > 1) result += "}";
		return result;
	}
	toArray() {
		const data = [];
		for (const interval of this.intervals) for (let j = interval.start; j <= interval.stop; j++) data.push(j);
		return data;
	}
	get length() {
		let result = 0;
		for (const interval of this.intervals) result += interval.length;
		return result;
	}
	elementName(vocabulary, token) {
		if (token === Token.EOF) return "<EOF>";
		if (token === Token.EPSILON) return "<EPSILON>";
		return vocabulary.getDisplayName(token);
	}
};
var valueToString = /* @__PURE__ */ __name((v) => {
	return v === null ? "null" : v;
}, "valueToString");
var arrayToString = /* @__PURE__ */ __name((value) => {
	return Array.isArray(value) ? "[" + value.map(valueToString).join(", ") + "]" : "null";
}, "arrayToString");
var equalArrays = /* @__PURE__ */ __name((a, b) => {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		const left = a[i];
		const right = b[i];
		if (left === right) continue;
		if (!left || !left.equals(right)) return false;
	}
	return true;
}, "equalArrays");
var equalNumberArrays = /* @__PURE__ */ __name((a, b) => {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}, "equalNumberArrays");
var escapeWhitespace = /* @__PURE__ */ __name((s, escapeSpaces = false) => {
	s = s.replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
	if (escapeSpaces) s = s.replace(/ /g, "·");
	return s;
}, "escapeWhitespace");
var SemanticContext = class _SemanticContext {
	static {
		__name(this, "SemanticContext");
	}
	cachedHashCode;
	static andContext(a, b) {
		if (a === null || a === _SemanticContext.NONE) return b;
		if (b === null || b === _SemanticContext.NONE) return a;
		const result = new AND(a, b);
		if (result.operands.length === 1) return result.operands[0];
		return result;
	}
	static orContext(a, b) {
		if (a === null) return b;
		if (b === null) return a;
		if (a === _SemanticContext.NONE || b === _SemanticContext.NONE) return _SemanticContext.NONE;
		const result = new OR(a, b);
		if (result.operands.length === 1) return result.operands[0];
		else return result;
	}
	static filterPrecedencePredicates(set) {
		const result = [];
		for (const context of set) if (context instanceof _SemanticContext.PrecedencePredicate) result.push(context);
		return result;
	}
	evalPrecedence(_parser, _parserCallStack) {
		return this;
	}
};
var AND = class _AND extends SemanticContext {
	static {
		__name(this, "AND");
	}
	operands;
	constructor(a, b) {
		super();
		const operands = new HashSet();
		if (a instanceof _AND) a.operands.forEach((o) => {
			operands.add(o);
		});
		else operands.add(a);
		if (b instanceof _AND) b.operands.forEach((o) => {
			operands.add(o);
		});
		else operands.add(b);
		const precedencePredicates = SemanticContext.filterPrecedencePredicates(operands);
		if (precedencePredicates.length > 0) {
			let reduced = null;
			precedencePredicates.forEach((p) => {
				if (reduced === null || p.precedence < reduced.precedence) reduced = p;
			});
			if (reduced) operands.add(reduced);
		}
		this.operands = operands.toArray();
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _AND)) return false;
		return equalArrays(this.operands, other.operands);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			for (const operand of this.operands) hash = MurmurHash.updateFromComparable(hash, operand);
			hash = MurmurHash.update(hash, 0xe3503b2c);
			this.cachedHashCode = MurmurHash.finish(hash, this.operands.length + 1);
		}
		return this.cachedHashCode;
	}
	evaluate(parser, parserCallStack) {
		for (const operand of this.operands) if (!operand.evaluate(parser, parserCallStack)) return false;
		return true;
	}
	evalPrecedence(parser, parserCallStack) {
		let differs = false;
		const operands = [];
		for (const context of this.operands) {
			const evaluated = context.evalPrecedence(parser, parserCallStack);
			differs ||= evaluated !== context;
			if (evaluated === null) return null;
			else if (evaluated !== SemanticContext.NONE) operands.push(evaluated);
		}
		if (!differs) return this;
		if (operands.length === 0) return SemanticContext.NONE;
		let result = null;
		operands.forEach((o) => {
			result = result === null ? o : SemanticContext.andContext(result, o);
		});
		return result;
	}
	toString() {
		const s = this.operands.map((o) => {
			return o.toString();
		});
		return (s.length > 3 ? s.slice(3) : s).join("&&");
	}
};
var OR = class _OR extends SemanticContext {
	static {
		__name(this, "OR");
	}
	operands;
	constructor(a, b) {
		super();
		const operands = new HashSet();
		if (a instanceof _OR) a.operands.forEach((o) => {
			operands.add(o);
		});
		else operands.add(a);
		if (b instanceof _OR) b.operands.forEach((o) => {
			operands.add(o);
		});
		else operands.add(b);
		const precedencePredicates = SemanticContext.filterPrecedencePredicates(operands);
		if (precedencePredicates.length > 0) {
			const s = precedencePredicates.sort((a2, b2) => {
				return a2.compareTo(b2);
			});
			const reduced = s[s.length - 1];
			operands.add(reduced);
		}
		this.operands = operands.toArray();
	}
	equals(other) {
		if (this === other) return true;
		else if (!(other instanceof _OR)) return false;
		else return equalArrays(this.operands, other.operands);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			for (const operand of this.operands) hash = MurmurHash.updateFromComparable(hash, operand);
			hash = MurmurHash.update(hash, 0xc9a94287);
			this.cachedHashCode = MurmurHash.finish(hash, this.operands.length + 1);
		}
		return this.cachedHashCode;
	}
	evaluate(parser, parserCallStack) {
		for (const operand of this.operands) if (operand.evaluate(parser, parserCallStack)) return true;
		return false;
	}
	evalPrecedence(parser, parserCallStack) {
		let differs = false;
		const operands = [];
		for (const context of this.operands) {
			const evaluated = context.evalPrecedence(parser, parserCallStack);
			differs ||= evaluated !== context;
			if (evaluated === SemanticContext.NONE) return SemanticContext.NONE;
			else if (evaluated !== null) operands.push(evaluated);
		}
		if (!differs) return this;
		if (operands.length === 0) return null;
		let result = null;
		operands.forEach((o) => {
			result = result === null ? o : SemanticContext.orContext(result, o);
		});
		return result;
	}
	toString() {
		const s = this.operands.map((o) => {
			return o.toString();
		});
		return (s.length > 3 ? s.slice(3) : s).join("||");
	}
};
((SemanticContext2) => {
	class Predicate extends SemanticContext2 {
		static {
			__name(this, "Predicate");
		}
		ruleIndex;
		predIndex;
		isCtxDependent;
		constructor(ruleIndex, predIndex, isCtxDependent) {
			super();
			this.ruleIndex = ruleIndex ?? -1;
			this.predIndex = predIndex ?? -1;
			this.isCtxDependent = isCtxDependent ?? false;
		}
		evaluate(parser, outerContext) {
			const localctx = this.isCtxDependent ? outerContext : null;
			return parser.sempred(localctx, this.ruleIndex, this.predIndex);
		}
		hashCode() {
			if (this.cachedHashCode === void 0) {
				let hashCode = MurmurHash.initialize();
				hashCode = MurmurHash.update(hashCode, this.ruleIndex);
				hashCode = MurmurHash.update(hashCode, this.predIndex);
				hashCode = MurmurHash.update(hashCode, this.isCtxDependent ? 1 : 0);
				hashCode = MurmurHash.finish(hashCode, 3);
				this.cachedHashCode = hashCode;
			}
			return this.cachedHashCode;
		}
		equals(other) {
			if (this === other) return true;
			return this.ruleIndex === other.ruleIndex && this.predIndex === other.predIndex && this.isCtxDependent === other.isCtxDependent;
		}
		toString() {
			return "{" + this.ruleIndex + ":" + this.predIndex + "}?";
		}
	}
	SemanticContext2.Predicate = Predicate;
	class PrecedencePredicate extends SemanticContext2 {
		static {
			__name(this, "PrecedencePredicate");
		}
		precedence;
		constructor(precedence) {
			super();
			this.precedence = precedence ?? 0;
		}
		evaluate(parser, outerContext) {
			return parser.precpred(outerContext, this.precedence);
		}
		evalPrecedence(parser, outerContext) {
			if (parser.precpred(outerContext ?? null, this.precedence)) return SemanticContext2.NONE;
			return null;
		}
		compareTo(other) {
			return this.precedence - other.precedence;
		}
		hashCode() {
			return 31 + this.precedence;
		}
		equals(other) {
			if (this === other) return true;
			return this.precedence === other.precedence;
		}
		toString() {
			return "{" + this.precedence + ">=prec}?";
		}
	}
	SemanticContext2.PrecedencePredicate = PrecedencePredicate;
	SemanticContext2.NONE = new Predicate();
})(SemanticContext || (SemanticContext = {}));
var ATNConfig = class _ATNConfig {
	static {
		__name(this, "ATNConfig");
	}
	state;
	alt;
	reachesIntoOuterContext = false;
	precedenceFilterSuppressed = false;
	get semanticContext() {
		return this.#semanticContext;
	}
	cachedHashCode;
	#context = null;
	#semanticContext;
	constructor(c, state, context, semanticContext) {
		this.state = state;
		this.alt = c.alt;
		this.context = context;
		this.#semanticContext = semanticContext ?? SemanticContext.NONE;
		this.reachesIntoOuterContext = c.reachesIntoOuterContext;
		if (c.precedenceFilterSuppressed !== void 0) this.precedenceFilterSuppressed = c.precedenceFilterSuppressed;
	}
	static duplicate(old, semanticContext) {
		return new _ATNConfig(old, old.state, old.context, semanticContext ?? old.semanticContext);
	}
	static createWithContext(state, alt, context, semanticContext) {
		return new _ATNConfig({ alt }, state, context, semanticContext);
	}
	static createWithConfig(state, config, context) {
		return new _ATNConfig(config, state, context ?? config.context, config.semanticContext);
	}
	static createWithSemanticContext(state, c, semanticContext) {
		return new _ATNConfig(c, state ?? c.state, c.context, semanticContext);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hashCode = MurmurHash.initialize(7);
			hashCode = MurmurHash.update(hashCode, this.state.stateNumber);
			hashCode = MurmurHash.update(hashCode, this.alt);
			hashCode = MurmurHash.updateFromComparable(hashCode, this.#context);
			hashCode = MurmurHash.updateFromComparable(hashCode, this.semanticContext);
			hashCode = MurmurHash.finish(hashCode, 4);
			this.cachedHashCode = hashCode;
		}
		return this.cachedHashCode;
	}
	get context() {
		return this.#context;
	}
	set context(context) {
		this.#context = context;
		this.cachedHashCode = void 0;
	}
	equals(other) {
		if (this === other) return true;
		return this.state.stateNumber === other.state.stateNumber && this.alt === other.alt && (this.context === null ? other.context === null : this.context.equals(other.context)) && this.semanticContext.equals(other.semanticContext) && this.precedenceFilterSuppressed === other.precedenceFilterSuppressed;
	}
	toString(_recog, showAlt = true) {
		let alt = "";
		if (showAlt) alt = "," + this.alt;
		return "(" + this.state + alt + (this.context !== null ? ",[" + this.context.toString() + "]" : "") + (this.semanticContext !== SemanticContext.NONE ? "," + this.semanticContext.toString() : "") + (this.reachesIntoOuterContext ? ",up=" + this.reachesIntoOuterContext : "") + ")";
	}
};
var ATNState = class _ATNState {
	static {
		__name(this, "ATNState");
	}
	static INVALID_STATE_NUMBER = -1;
	static INVALID_TYPE = 0;
	static BASIC = 1;
	static RULE_START = 2;
	static BLOCK_START = 3;
	static PLUS_BLOCK_START = 4;
	static STAR_BLOCK_START = 5;
	static TOKEN_START = 6;
	static RULE_STOP = 7;
	static BLOCK_END = 8;
	static STAR_LOOP_BACK = 9;
	static STAR_LOOP_ENTRY = 10;
	static PLUS_LOOP_BACK = 11;
	static LOOP_END = 12;
	static stateType = _ATNState.INVALID_STATE_NUMBER;
	stateNumber = 0;
	ruleIndex = 0;
	epsilonOnlyTransitions = false;
	nextTokenWithinRule;
	transitions = [];
	hashCode() {
		return this.stateNumber;
	}
	equals(other) {
		return this.stateNumber === other.stateNumber;
	}
	toString() {
		return `${this.stateNumber}`;
	}
	addTransitionAtIndex(index, transition) {
		if (this.transitions.length === 0) this.epsilonOnlyTransitions = transition.isEpsilon;
		else if (this.epsilonOnlyTransitions !== transition.isEpsilon) this.epsilonOnlyTransitions = false;
		this.transitions.splice(index, 0, transition);
	}
	addTransition(transition) {
		if (this.transitions.length === 0) this.epsilonOnlyTransitions = transition.isEpsilon;
		else if (this.epsilonOnlyTransitions !== transition.isEpsilon) this.epsilonOnlyTransitions = false;
		this.transitions.push(transition);
	}
	setTransition(i, e) {
		this.transitions.splice(i, 1, e);
	}
	removeTransition(index) {
		return this.transitions.splice(index, 1)[0];
	}
};
var PredictionContext = class _PredictionContext {
	static {
		__name(this, "PredictionContext");
	}
	static EMPTY_RETURN_STATE = 0x7fffffff;
	static traceATNSimulator = false;
	cachedHashCode;
	constructor(cachedHashCode) {
		this.cachedHashCode = cachedHashCode;
	}
	static calculateEmptyHashCode() {
		let hash = MurmurHash.initialize(31);
		hash = MurmurHash.finish(hash, 0);
		return hash;
	}
	static calculateHashCodeSingle(parent, returnState) {
		let hash = MurmurHash.initialize(31);
		hash = MurmurHash.updateFromComparable(hash, parent);
		hash = MurmurHash.update(hash, returnState);
		hash = MurmurHash.finish(hash, 2);
		return hash;
	}
	static calculateHashCodeList(parents, returnStates) {
		let hash = MurmurHash.initialize(31);
		for (const parent of parents) hash = MurmurHash.updateFromComparable(hash, parent);
		for (const returnState of returnStates) hash = MurmurHash.update(hash, returnState);
		hash = MurmurHash.finish(hash, 2 * parents.length);
		return hash;
	}
	isEmpty() {
		return false;
	}
	hasEmptyPath() {
		return this.getReturnState(this.length - 1) === _PredictionContext.EMPTY_RETURN_STATE;
	}
	hashCode() {
		return this.cachedHashCode;
	}
	toString(_recog) {
		return "";
	}
};
var SingletonPredictionContext = class _SingletonPredictionContext extends PredictionContext {
	static {
		__name(this, "SingletonPredictionContext");
	}
	parent;
	returnState;
	constructor(parent, returnState) {
		super(parent ? PredictionContext.calculateHashCodeSingle(parent, returnState) : PredictionContext.calculateEmptyHashCode());
		this.parent = parent ?? null;
		this.returnState = returnState;
	}
	getParent(_index) {
		return this.parent;
	}
	getReturnState(_index) {
		return this.returnState;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _SingletonPredictionContext)) return false;
		if (this.hashCode() !== other.hashCode()) return false;
		if (this.returnState !== other.returnState) return false;
		if (this.parent == null) return other.parent == null;
		return this.parent.equals(other.parent);
	}
	toString() {
		const up = this.parent === null ? "" : this.parent.toString();
		if (up.length === 0) {
			if (this.returnState === PredictionContext.EMPTY_RETURN_STATE) return "$";
			return "" + this.returnState;
		} else return "" + this.returnState + " " + up;
	}
	get length() {
		return 1;
	}
};
var EmptyPredictionContext = class _EmptyPredictionContext extends SingletonPredictionContext {
	static {
		__name(this, "EmptyPredictionContext");
	}
	static instance = new _EmptyPredictionContext();
	constructor() {
		super(void 0, PredictionContext.EMPTY_RETURN_STATE);
	}
	isEmpty() {
		return true;
	}
	getParent() {
		return null;
	}
	getReturnState() {
		return this.returnState;
	}
	equals(other) {
		return this === other;
	}
	toString() {
		return "$";
	}
};
var Transition = class {
	static {
		__name(this, "Transition");
	}
	static INVALID = 0;
	static EPSILON = 1;
	static RANGE = 2;
	static RULE = 3;
	static PREDICATE = 4;
	static ATOM = 5;
	static ACTION = 6;
	static SET = 7;
	static NOT_SET = 8;
	static WILDCARD = 9;
	static PRECEDENCE = 10;
	target;
	constructor(target) {
		this.target = target;
	}
	get isEpsilon() {
		return false;
	}
	get label() {
		return null;
	}
	toString() {
		return "";
	}
};
var SetTransition = class extends Transition {
	static {
		__name(this, "SetTransition");
	}
	set;
	constructor(target, set) {
		super(target);
		if (set) this.set = set;
		else this.set = IntervalSet.of(Token.INVALID_TYPE, Token.INVALID_TYPE);
	}
	get transitionType() {
		return Transition.SET;
	}
	get label() {
		return this.set;
	}
	matches(symbol, _minVocabSymbol, _maxVocabSymbol) {
		return this.set.contains(symbol);
	}
	toString() {
		return this.set.toString();
	}
};
var NotSetTransition = class extends SetTransition {
	static {
		__name(this, "NotSetTransition");
	}
	get transitionType() {
		return Transition.NOT_SET;
	}
	matches(symbol, minVocabSymbol, maxVocabSymbol) {
		return symbol >= minVocabSymbol && symbol <= maxVocabSymbol && !super.matches(symbol, minVocabSymbol, maxVocabSymbol);
	}
	toString() {
		return "~" + super.toString();
	}
};
var MapKeyEqualityComparator = class {
	static {
		__name(this, "MapKeyEqualityComparator");
	}
	keyComparator;
	constructor(keyComparator) {
		this.keyComparator = keyComparator;
	}
	hashCode(obj) {
		return this.keyComparator.hashCode(obj.key);
	}
	equals(a, b) {
		return this.keyComparator.equals(a.key, b.key);
	}
};
var HashMap = class _HashMap {
	static {
		__name(this, "HashMap");
	}
	backingStore;
	constructor(keyComparer) {
		if (keyComparer instanceof _HashMap) this.backingStore = new HashSet(keyComparer.backingStore);
		else {
			keyComparer = keyComparer ?? DefaultEqualityComparator.instance;
			this.backingStore = new HashSet(new MapKeyEqualityComparator(keyComparer));
		}
	}
	clear() {
		this.backingStore.clear();
	}
	containsKey(key) {
		return this.backingStore.contains({ key });
	}
	get(key) {
		const bucket = this.backingStore.get({ key });
		if (!bucket) return;
		return bucket.value;
	}
	get isEmpty() {
		return this.backingStore.isEmpty;
	}
	set(key, value) {
		const element = this.backingStore.get({
			key,
			value
		});
		let result;
		if (!element) this.backingStore.add({
			key,
			value
		});
		else {
			result = element.value;
			element.value = value;
		}
		return result;
	}
	setIfAbsent(key, value) {
		const element = this.backingStore.get({
			key,
			value
		});
		let result;
		if (!element) this.backingStore.add({
			key,
			value
		});
		else result = element.value;
		return result;
	}
	keys() {
		return this.backingStore.toArray().map((bucket) => {
			return bucket.key;
		});
	}
	values() {
		return this.backingStore.toArray().map((bucket) => {
			return bucket.value;
		});
	}
	get size() {
		return this.backingStore.size;
	}
	hashCode() {
		return this.backingStore.hashCode();
	}
	equals(o) {
		return this.backingStore.equals(o.backingStore);
	}
};
var TerminalNode = class {
	static {
		__name(this, "TerminalNode");
	}
	parent = null;
	symbol;
	constructor(symbol) {
		this.symbol = symbol;
	}
	getChild(_i) {
		return null;
	}
	getSymbol() {
		return this.symbol;
	}
	getPayload() {
		return this.symbol;
	}
	getSourceInterval() {
		if (this.symbol === null) return Interval.INVALID_INTERVAL;
		const tokenIndex = this.symbol.tokenIndex;
		return new Interval(tokenIndex, tokenIndex);
	}
	getChildCount() {
		return 0;
	}
	accept(visitor) {
		return visitor.visitTerminal(this);
	}
	getText() {
		return this.symbol?.text ?? "";
	}
	toString() {
		if (this.symbol?.type === Token.EOF) return "<EOF>";
		else return this.symbol?.text ?? "";
	}
	toStringTree() {
		return this.toString();
	}
};
var ErrorNode = class extends TerminalNode {
	static {
		__name(this, "ErrorNode");
	}
	accept(visitor) {
		return visitor.visitErrorNode(this);
	}
};
var CommonToken = class _CommonToken {
	static {
		__name(this, "CommonToken");
	}
	static EMPTY_SOURCE = [null, null];
	source;
	tokenIndex;
	start;
	stop;
	type;
	line;
	column;
	channel;
	#text;
	constructor(details) {
		this.type = details.type;
		this.source = details.source;
		this.tokenIndex = details.tokenIndex ?? -1;
		this.line = details.line ?? 0;
		this.column = details.column ?? -1;
		this.channel = details.channel ?? Token.DEFAULT_CHANNEL;
		this.start = details.start ?? 0;
		this.stop = details.stop ?? 0;
		this.#text = details.text;
		if (details.line === void 0 && details.source[0] !== null) this.line = details.source[0].line;
		if (details.column === void 0 && details.source[0] !== null) this.column = details.source[0].column;
	}
	static fromToken(token) {
		const source = [token.tokenSource, token.inputStream];
		return new _CommonToken({
			type: token.type,
			line: token.line,
			tokenIndex: token.tokenIndex,
			column: token.column,
			channel: token.channel,
			start: token.start,
			stop: token.stop,
			text: token.text,
			source
		});
	}
	static fromType(type, text) {
		return new _CommonToken({
			type,
			text,
			source: _CommonToken.EMPTY_SOURCE
		});
	}
	static fromSource(source, type, channel, start, stop) {
		return new _CommonToken({
			type,
			channel,
			start,
			stop,
			source
		});
	}
	get tokenSource() {
		return this.source[0];
	}
	get inputStream() {
		return this.source[1];
	}
	set inputStream(input) {
		this.source[1] = input;
	}
	clone() {
		return new _CommonToken({
			source: this.source,
			type: this.type,
			channel: this.channel,
			start: this.start,
			stop: this.stop,
			tokenIndex: this.tokenIndex,
			line: this.line,
			column: this.column,
			text: this.#text
		});
	}
	toString(recognizer) {
		let channelStr = "";
		if (this.channel > 0) channelStr = ",channel=" + this.channel;
		let text = this.text;
		if (text) {
			text = text.replace(/\n/g, "\\n");
			text = text.replace(/\r/g, "\\r");
			text = text.replace(/\t/g, "\\t");
		} else text = "<no text>";
		let typeString = String(this.type);
		if (recognizer) typeString = recognizer.vocabulary.getDisplayName(this.type) ?? "<unknown>";
		return "[@" + this.tokenIndex + "," + this.start + ":" + this.stop + "='" + text + "',<" + typeString + ">" + channelStr + "," + this.line + ":" + this.column + "]";
	}
	get text() {
		if (this.#text !== void 0) return this.#text;
		const input = this.inputStream;
		if (!input) return;
		const n2 = input.size;
		if (this.start < n2 && this.stop < n2) return input.getTextFromRange(this.start, this.stop);
		return "<EOF>";
	}
	set text(text) {
		this.#text = text;
	}
	setText(text) {
		this.#text = text;
	}
	setType(ttype) {
		this.type = ttype;
	}
	setLine(line) {
		this.line = line;
	}
	setCharPositionInLine(pos) {
		this.column = pos;
	}
	setChannel(channel) {
		this.channel = channel;
	}
	setTokenIndex(index) {
		this.tokenIndex = index;
	}
};
var Trees = class _Trees {
	static {
		__name(this, "Trees");
	}
	static toStringTree(tree, ruleNames, recog) {
		ruleNames = ruleNames ?? null;
		if (recog) ruleNames = recog.ruleNames;
		let s = _Trees.getNodeText(tree, ruleNames);
		s = escapeWhitespace(s, false);
		const c = tree.getChildCount();
		if (c === 0) return s;
		let res = "(" + s + " ";
		if (c > 0) {
			s = _Trees.toStringTree(tree.getChild(0), ruleNames);
			res = res.concat(s);
		}
		for (let i = 1; i < c; i++) {
			s = _Trees.toStringTree(tree.getChild(i), ruleNames);
			res = res.concat(" " + s);
		}
		res = res.concat(")");
		return res;
	}
	static getNodeText(t, ruleNames, recog) {
		ruleNames = ruleNames ?? null;
		if (recog) ruleNames = recog.ruleNames;
		if (ruleNames !== null) {
			if (t instanceof ParserRuleContext) {
				const altNumber = t.ruleContext.getAltNumber();
				if (altNumber !== 0) return ruleNames[t.ruleIndex] + ":" + altNumber;
				return ruleNames[t.ruleIndex];
			} else if (t instanceof ErrorNode) return t.toString();
			else if (t instanceof TerminalNode) return t.symbol.text;
		}
		const payload = t.getPayload();
		if (isToken(payload)) return payload.text;
		return String(t.getPayload());
	}
	static getChildren(t) {
		const list = [];
		for (let i = 0; i < t.getChildCount(); i++) list.push(t.getChild(i));
		return list;
	}
	static getAncestors(t) {
		if (t.parent === null) return [];
		let ancestors = [];
		let p = t.parent;
		while (p !== null) {
			ancestors = [p].concat(ancestors);
			p = p.parent;
		}
		return ancestors;
	}
	static isAncestorOf(t, u) {
		if (t === null || u === null || t.parent === null) return false;
		let p = u.parent;
		while (p !== null) {
			if (t === p) return true;
			p = p.parent;
		}
		return false;
	}
	static findAllTokenNodes(t, ttype) {
		return _Trees.findAllNodes(t, ttype, true);
	}
	static findAllRuleNodes(t, ruleIndex) {
		return _Trees.findAllNodes(t, ruleIndex, false);
	}
	static findAllNodes(t, index, findTokens) {
		const nodes = [];
		_Trees.doFindAllNodes(t, index, findTokens, nodes);
		return nodes;
	}
	static descendants(t) {
		let nodes = [t];
		for (let i = 0; i < t.getChildCount(); i++) nodes = nodes.concat(_Trees.descendants(t.getChild(i)));
		return nodes;
	}
	static getRootOfSubtreeEnclosingRegion(t, startTokenIndex, stopTokenIndex) {
		const n2 = t.getChildCount();
		for (let i = 0; i < n2; i++) {
			const child = t.getChild(i);
			const r = this.getRootOfSubtreeEnclosingRegion(child, startTokenIndex, stopTokenIndex);
			if (r !== null) return r;
		}
		if (t instanceof ParserRuleContext) {
			if (startTokenIndex >= t.start.tokenIndex && (t.stop === null || stopTokenIndex <= t.stop.tokenIndex)) return t;
		}
		return null;
	}
	static stripChildrenOutOfRange(t, root, startIndex, stopIndex) {
		if (t === null) return;
		for (let i = 0; i < t.getChildCount(); i++) {
			const child = t.getChild(i);
			const range = child.getSourceInterval();
			if (t instanceof ParserRuleContext && (range.stop < startIndex || range.start > stopIndex)) {
				if (this.isAncestorOf(child, root)) {
					const abbrev = CommonToken.fromType(Token.INVALID_TYPE, "...");
					t.children[i] = new TerminalNode(abbrev);
				}
			}
		}
	}
	static doFindAllNodes(t, index, findTokens, nodes) {
		if (findTokens && t instanceof TerminalNode) {
			if (t.symbol?.type === index) nodes.push(t);
		} else if (!findTokens && t instanceof ParserRuleContext) {
			if (t.ruleIndex === index) nodes.push(t);
		}
		for (let i = 0; i < t.getChildCount(); i++) _Trees.doFindAllNodes(t.getChild(i), index, findTokens, nodes);
	}
};
var ParserRuleContext = class _ParserRuleContext {
	static {
		__name(this, "ParserRuleContext");
	}
	static empty = new _ParserRuleContext(null);
	start = null;
	stop = null;
	children = [];
	invokingState;
	parent;
	constructor(parent, invokingStateNumber = -1) {
		this.parent = parent;
		this.invokingState = invokingStateNumber;
	}
	copyFrom(ctx) {
		this.parent = ctx.parent;
		this.invokingState = ctx.invokingState;
		this.children.slice(0, this.children.length);
		this.start = ctx.start;
		this.stop = ctx.stop;
		if (ctx.children) ctx.children.forEach((child) => {
			if (child instanceof ErrorNode) {
				this.children.push(child);
				child.parent = this;
			}
		});
	}
	enterRule(_listener) {}
	exitRule(_listener) {}
	addChild(child) {
		this.children.push(child);
		return child;
	}
	removeLastChild() {
		this.children.pop();
	}
	addTokenNode(token) {
		const node = new TerminalNode(token);
		this.children.push(node);
		node.parent = this;
		return node;
	}
	addErrorNode(errorNode) {
		errorNode.parent = this;
		this.children.push(errorNode);
		return errorNode;
	}
	getChild(i, type) {
		if (i < 0 || i >= this.children.length) return null;
		if (!type) return this.children[i];
		for (const child of this.children) if (child instanceof type) {
			if (i === 0) return child;
			else i -= 1;
		}
		return null;
	}
	getToken(ttype, i) {
		if (i < 0 || i >= this.children.length) return null;
		for (const child of this.children) if ("symbol" in child) {
			if (child.symbol?.type === ttype) {
				if (i === 0) return child;
				else i -= 1;
			}
		}
		return null;
	}
	getTokens(ttype) {
		const tokens = [];
		for (const child of this.children) if ("symbol" in child) {
			if (child.symbol?.type === ttype) tokens.push(child);
		}
		return tokens;
	}
	getRuleContext(index, ctxType) {
		return this.getChild(index, ctxType);
	}
	getRuleContexts(ctxType) {
		const contexts = [];
		for (const child of this.children) if (child instanceof ctxType) contexts.push(child);
		return contexts;
	}
	getChildCount() {
		return this.children.length;
	}
	getSourceInterval() {
		if (this.start === null) return Interval.INVALID_INTERVAL;
		if (this.stop === null || this.stop.tokenIndex < this.start.tokenIndex) return new Interval(this.start.tokenIndex, this.start.tokenIndex - 1);
		return new Interval(this.start.tokenIndex, this.stop.tokenIndex);
	}
	depth() {
		let n2 = 0;
		let p = this;
		while (p !== null) {
			p = p.parent;
			n2 += 1;
		}
		return n2;
	}
	isEmpty() {
		return this.invokingState === -1;
	}
	get ruleContext() {
		return this;
	}
	get ruleIndex() {
		return -1;
	}
	getPayload() {
		return this;
	}
	getText() {
		if (this.children.length === 0) return "";
		return this.children.map((child) => {
			return child.getText();
		}).join("");
	}
	getAltNumber() {
		return ATN.INVALID_ALT_NUMBER;
	}
	setAltNumber(_altNumber) {}
	accept(visitor) {
		return visitor.visitChildren(this);
	}
	toStringTree(...args) {
		if (args.length < 2) return Trees.toStringTree(this, null, args[0]);
		return Trees.toStringTree(this, args[0], args[1]);
	}
	toString(ruleNames, stop) {
		ruleNames = ruleNames ?? null;
		stop = stop ?? null;
		let p = this;
		let s = "[";
		while (p !== null && p !== stop) {
			if (ruleNames === null) {
				if (!p.isEmpty()) s += p.invokingState;
			} else {
				const ri = p.ruleIndex;
				const ruleName = ri >= 0 && ri < ruleNames.length ? ruleNames[ri] : "" + ri;
				s += ruleName;
			}
			if (p.parent !== null && (ruleNames !== null || !p.parent.isEmpty())) s += " ";
			p = p.parent;
		}
		s += "]";
		return s;
	}
};
var ArrayPredictionContext = class _ArrayPredictionContext extends PredictionContext {
	static {
		__name(this, "ArrayPredictionContext");
	}
	parents = [];
	returnStates = [];
	constructor(parents, returnStates) {
		super(PredictionContext.calculateHashCodeList(parents, returnStates));
		this.parents = parents;
		this.returnStates = returnStates;
		return this;
	}
	isEmpty() {
		return this.returnStates[0] === PredictionContext.EMPTY_RETURN_STATE;
	}
	get length() {
		return this.returnStates.length;
	}
	getParent(index) {
		return this.parents[index];
	}
	getReturnState(index) {
		return this.returnStates[index];
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _ArrayPredictionContext) || this.hashCode() !== other.hashCode()) return false;
		return equalNumberArrays(this.returnStates, other.returnStates) && equalArrays(this.parents, other.parents);
	}
	toString() {
		if (this.isEmpty()) return "[]";
		const entries = [];
		for (let i = 0; i < this.returnStates.length; i++) {
			if (this.returnStates[i] === PredictionContext.EMPTY_RETURN_STATE) {
				entries.push("$");
				continue;
			}
			entries.push(this.returnStates[i].toString());
			if (this.parents[i]) entries.push(this.parents[i].toString());
			else entries.push("null");
		}
		return `[${entries.join(", ")}]`;
	}
};
var createSingletonPredictionContext = /* @__PURE__ */ __name((parent, returnState) => {
	if (returnState === PredictionContext.EMPTY_RETURN_STATE && parent === null) return EmptyPredictionContext.instance;
	else return new SingletonPredictionContext(parent, returnState);
}, "createSingletonPredictionContext");
var predictionContextFromRuleContext = /* @__PURE__ */ __name((atn, outerContext) => {
	if (!outerContext) outerContext = ParserRuleContext.empty;
	if (!outerContext.parent || outerContext === ParserRuleContext.empty) return EmptyPredictionContext.instance;
	return createSingletonPredictionContext(predictionContextFromRuleContext(atn, outerContext.parent), atn.states[outerContext.invokingState].transitions[0].followState.stateNumber);
}, "predictionContextFromRuleContext");
var getCachedPredictionContext = /* @__PURE__ */ __name((context, contextCache, visited) => {
	if (context.isEmpty()) return context;
	let existing = visited.get(context);
	if (existing) return existing;
	existing = contextCache.get(context);
	if (existing) {
		visited.set(context, existing);
		return existing;
	}
	let changed = false;
	let parents = [];
	for (let i = 0; i < parents.length; i++) {
		const parent = getCachedPredictionContext(context.getParent(i), contextCache, visited);
		if (changed || parent !== context.getParent(i)) {
			if (!changed) {
				parents = [];
				for (let j = 0; j < context.length; j++) parents[j] = context.getParent(j);
				changed = true;
			}
			parents[i] = parent;
		}
	}
	if (!changed) {
		contextCache.add(context);
		visited.set(context, context);
		return context;
	}
	let updated;
	if (parents.length === 0) updated = EmptyPredictionContext.instance;
	else if (parents.length === 1) updated = createSingletonPredictionContext(parents[0] ?? void 0, context.getReturnState(0));
	else updated = new ArrayPredictionContext(parents, context.returnStates);
	contextCache.add(updated);
	visited.set(updated, updated);
	visited.set(context, updated);
	return updated;
}, "getCachedPredictionContext");
var merge = /* @__PURE__ */ __name((a, b, rootIsWildcard, mergeCache) => {
	if (a === b || a.equals(b)) return a;
	if (a instanceof SingletonPredictionContext && b instanceof SingletonPredictionContext) return mergeSingletons(a, b, rootIsWildcard, mergeCache);
	if (rootIsWildcard) {
		if (a instanceof EmptyPredictionContext) return a;
		if (b instanceof EmptyPredictionContext) return b;
	}
	if (a instanceof SingletonPredictionContext) a = new ArrayPredictionContext([a.parent], [a.returnState]);
	if (b instanceof SingletonPredictionContext) b = new ArrayPredictionContext([b.parent], [b.returnState]);
	return mergeArrays(a, b, rootIsWildcard, mergeCache);
}, "merge");
var mergeArrays = /* @__PURE__ */ __name((a, b, rootIsWildcard, mergeCache) => {
	if (mergeCache) {
		let previous = mergeCache.get(a, b);
		if (previous) return previous;
		previous = mergeCache.get(b, a);
		if (previous) return previous;
	}
	let i = 0;
	let j = 0;
	let k = 0;
	let mergedReturnStates = new Array(a.returnStates.length + b.returnStates.length).fill(0);
	let mergedParents = new Array(a.returnStates.length + b.returnStates.length).fill(null);
	while (i < a.returnStates.length && j < b.returnStates.length) {
		const aParent = a.parents[i];
		const bParent = b.parents[j];
		if (a.returnStates[i] === b.returnStates[j]) {
			const payload = a.returnStates[i];
			if (payload === PredictionContext.EMPTY_RETURN_STATE && aParent === null && bParent === null || aParent !== null && bParent !== null && aParent === bParent) {
				mergedParents[k] = aParent;
				mergedReturnStates[k] = payload;
			} else {
				mergedParents[k] = merge(aParent, bParent, rootIsWildcard, mergeCache);
				mergedReturnStates[k] = payload;
			}
			i += 1;
			j += 1;
		} else if (a.returnStates[i] < b.returnStates[j]) {
			mergedParents[k] = aParent;
			mergedReturnStates[k] = a.returnStates[i];
			i += 1;
		} else {
			mergedParents[k] = bParent;
			mergedReturnStates[k] = b.returnStates[j];
			j += 1;
		}
		k += 1;
	}
	if (i < a.returnStates.length) for (let p = i; p < a.returnStates.length; p++) {
		mergedParents[k] = a.parents[p];
		mergedReturnStates[k] = a.returnStates[p];
		k += 1;
	}
	else for (let p = j; p < b.returnStates.length; p++) {
		mergedParents[k] = b.parents[p];
		mergedReturnStates[k] = b.returnStates[p];
		k += 1;
	}
	if (k < mergedParents.length) {
		if (k === 1) {
			const aNew = createSingletonPredictionContext(mergedParents[0] ?? void 0, mergedReturnStates[0]);
			if (mergeCache !== null) mergeCache.set(a, b, aNew);
			return aNew;
		}
		mergedParents = mergedParents.slice(0, k);
		mergedReturnStates = mergedReturnStates.slice(0, k);
	}
	const merged = new ArrayPredictionContext(mergedParents, mergedReturnStates);
	if (merged.equals(a)) {
		if (mergeCache !== null) mergeCache.set(a, b, a);
		if (PredictionContext.traceATNSimulator) console.log("mergeArrays a=" + a + ",b=" + b + " -> a");
		return a;
	}
	if (merged.equals(b)) {
		if (mergeCache !== null) mergeCache.set(a, b, b);
		return b;
	}
	combineCommonParents(mergedParents);
	if (mergeCache !== null) mergeCache.set(a, b, merged);
	if (PredictionContext.traceATNSimulator) console.log("mergeArrays a=" + a + ",b=" + b + " -> " + merged);
	return merged;
}, "mergeArrays");
var combineCommonParents = /* @__PURE__ */ __name((parents) => {
	const uniqueParents = new HashMap(ObjectEqualityComparator.instance);
	for (const parent of parents) if (parent) {
		if (!uniqueParents.containsKey(parent)) uniqueParents.set(parent, parent);
	}
	for (let q = 0; q < parents.length; q++) if (parents[q]) parents[q] = uniqueParents.get(parents[q]) ?? null;
}, "combineCommonParents");
var mergeSingletons = /* @__PURE__ */ __name((a, b, rootIsWildcard, mergeCache) => {
	if (mergeCache !== null) {
		let previous = mergeCache.get(a, b);
		if (previous !== null) return previous;
		previous = mergeCache.get(b, a);
		if (previous !== null) return previous;
	}
	const rootMerge = mergeRoot(a, b, rootIsWildcard);
	if (rootMerge !== null) {
		if (mergeCache !== null) mergeCache.set(a, b, rootMerge);
		return rootMerge;
	}
	if (a.returnState === b.returnState) {
		const parent = merge(a.parent, b.parent, rootIsWildcard, mergeCache);
		if (parent === a.parent) return a;
		if (parent === b.parent) return b;
		const spc = createSingletonPredictionContext(parent, a.returnState);
		if (mergeCache !== null) mergeCache.set(a, b, spc);
		return spc;
	} else {
		let singleParent = null;
		if (a === b || a.parent !== null && a.parent.equals(b.parent)) singleParent = a.parent;
		if (singleParent !== null) {
			const payloads2 = [a.returnState, b.returnState];
			if (a.returnState > b.returnState) {
				payloads2[0] = b.returnState;
				payloads2[1] = a.returnState;
			}
			const apc = new ArrayPredictionContext([singleParent, singleParent], payloads2);
			if (mergeCache !== null) mergeCache.set(a, b, apc);
			return apc;
		}
		const payloads = [a.returnState, b.returnState];
		let parents = [a.parent, b.parent];
		if (a.returnState > b.returnState) {
			payloads[0] = b.returnState;
			payloads[1] = a.returnState;
			parents = [b.parent, a.parent];
		}
		const aNew = new ArrayPredictionContext(parents, payloads);
		if (mergeCache !== null) mergeCache.set(a, b, aNew);
		return aNew;
	}
}, "mergeSingletons");
var mergeRoot = /* @__PURE__ */ __name((a, b, rootIsWildcard) => {
	if (rootIsWildcard) {
		if (a === EmptyPredictionContext.instance || b === EmptyPredictionContext.instance) return EmptyPredictionContext.instance;
	} else {
		if (a === EmptyPredictionContext.instance && b === EmptyPredictionContext.instance) return EmptyPredictionContext.instance;
		if (a === EmptyPredictionContext.instance) {
			const payloads = [b.returnState, PredictionContext.EMPTY_RETURN_STATE];
			return new ArrayPredictionContext([b.parent, null], payloads);
		}
		if (b === EmptyPredictionContext.instance) {
			const payloads = [a.returnState, PredictionContext.EMPTY_RETURN_STATE];
			return new ArrayPredictionContext([a.parent, null], payloads);
		}
	}
	return null;
}, "mergeRoot");
var LL1Analyzer = class _LL1Analyzer {
	constructor(atn) {
		this.atn = atn;
	}
	static {
		__name(this, "LL1Analyzer");
	}
	static hitPredicate = Token.INVALID_TYPE;
	getDecisionLookahead(s) {
		const count = s.transitions.length;
		const look = new Array(count);
		for (let alt = 0; alt < count; alt++) {
			const set = new IntervalSet();
			const lookBusy = new HashSet();
			this.doLook(s.transitions[alt].target, void 0, EmptyPredictionContext.instance, set, lookBusy, new BitSet(), false, false);
			if (set.length > 0 && !set.contains(_LL1Analyzer.hitPredicate)) look[alt] = set;
		}
		return look;
	}
	look(s, stopState, ctx) {
		const r = new IntervalSet();
		const lookContext = ctx ? predictionContextFromRuleContext(this.atn, ctx) : null;
		this.doLook(s, stopState, lookContext, r, new HashSet(), new BitSet(), true, true);
		return r;
	}
	doLook(s, stopState, ctx, look, lookBusy, calledRuleStack, seeThruPreds, addEOF) {
		const c = ATNConfig.createWithContext(s, 0, ctx);
		if (lookBusy.get(c)) return;
		lookBusy.add(c);
		if (s === stopState) {
			if (!ctx) {
				look.addOne(Token.EPSILON);
				return;
			} else if (ctx.isEmpty() && addEOF) {
				look.addOne(Token.EOF);
				return;
			}
		}
		if (s.constructor.stateType === ATNState.RULE_STOP) {
			if (!ctx) {
				look.addOne(Token.EPSILON);
				return;
			} else if (ctx.isEmpty() && addEOF) {
				look.addOne(Token.EOF);
				return;
			}
			if (ctx !== EmptyPredictionContext.instance) {
				const removed = calledRuleStack.get(s.ruleIndex);
				try {
					calledRuleStack.clear(s.ruleIndex);
					for (let i = 0; i < ctx.length; i++) {
						const returnState = this.atn.states[ctx.getReturnState(i)];
						this.doLook(returnState, stopState, ctx.getParent(i), look, lookBusy, calledRuleStack, seeThruPreds, addEOF);
					}
				} finally {
					if (removed) calledRuleStack.set(s.ruleIndex);
				}
				return;
			}
		}
		for (const t of s.transitions) switch (t.transitionType) {
			case Transition.RULE: {
				if (calledRuleStack.get(t.target.ruleIndex)) continue;
				const newContext = createSingletonPredictionContext(ctx ?? void 0, t.followState.stateNumber);
				try {
					calledRuleStack.set(t.target.ruleIndex);
					this.doLook(t.target, stopState, newContext, look, lookBusy, calledRuleStack, seeThruPreds, addEOF);
				} finally {
					calledRuleStack.clear(t.target.ruleIndex);
				}
				break;
			}
			case Transition.PREDICATE:
			case Transition.PRECEDENCE:
				if (seeThruPreds) this.doLook(t.target, stopState, ctx, look, lookBusy, calledRuleStack, seeThruPreds, addEOF);
				else look.addOne(_LL1Analyzer.hitPredicate);
				break;
			case Transition.WILDCARD:
				look.addRange(Token.MIN_USER_TOKEN_TYPE, this.atn.maxTokenType);
				break;
			default: if (t.isEpsilon) this.doLook(t.target, stopState, ctx, look, lookBusy, calledRuleStack, seeThruPreds, addEOF);
			else {
				let set = t.label;
				if (set) {
					if (t instanceof NotSetTransition) set = set.complement(Token.MIN_USER_TOKEN_TYPE, this.atn.maxTokenType);
					look.addSet(set);
				}
			}
		}
	}
};
var ATN = class {
	static {
		__name(this, "ATN");
	}
	static INVALID_ALT_NUMBER = 0;
	static LEXER = 0;
	static PARSER = 1;
	grammarType;
	maxTokenType;
	states = [];
	decisionToState = [];
	ruleToStartState = [];
	ruleToStopState = [];
	modeNameToStartState = /* @__PURE__ */ new Map();
	ruleToTokenType = [];
	lexerActions = [];
	modeToStartState = [];
	analyzer;
	constructor(grammarType, maxTokenType) {
		this.grammarType = grammarType;
		this.maxTokenType = maxTokenType;
		this.analyzer = new LL1Analyzer(this);
	}
	nextTokens(atnState, ctx) {
		if (!ctx && atnState.nextTokenWithinRule) return atnState.nextTokenWithinRule;
		const next = this.analyzer.look(atnState, void 0, ctx);
		if (!ctx) atnState.nextTokenWithinRule = next;
		return next;
	}
	addState(state) {
		if (state) state.stateNumber = this.states.length;
		this.states.push(state);
	}
	removeState(state) {
		this.states[state.stateNumber] = null;
	}
	defineDecisionState(s) {
		this.decisionToState.push(s);
		s.decision = this.decisionToState.length - 1;
		return s.decision;
	}
	getDecisionState(decision) {
		if (this.decisionToState.length === 0) return null;
		else return this.decisionToState[decision];
	}
	getNumberOfDecisions() {
		return this.decisionToState.length;
	}
	getExpectedTokens(stateNumber, context) {
		if (stateNumber < 0 || stateNumber >= this.states.length) throw new Error("Invalid state number.");
		const s = this.states[stateNumber];
		let following = this.nextTokens(s);
		if (!following.contains(Token.EPSILON)) return following;
		let ctx = context;
		const expected = new IntervalSet();
		expected.addSet(following);
		expected.removeOne(Token.EPSILON);
		while (ctx !== null && ctx.invokingState >= 0 && following.contains(Token.EPSILON)) {
			const rt = this.states[ctx.invokingState].transitions[0];
			following = this.nextTokens(rt.followState);
			expected.addSet(following);
			expected.removeOne(Token.EPSILON);
			ctx = ctx.parent;
		}
		if (following.contains(Token.EPSILON)) expected.addOne(Token.EOF);
		return expected;
	}
};
var KeyTypeEqualityComparer = class _KeyTypeEqualityComparer {
	static {
		__name(this, "KeyTypeEqualityComparer");
	}
	static instance = new _KeyTypeEqualityComparer();
	hashCode(config) {
		let hashCode = 7;
		hashCode = 31 * hashCode + config.state.stateNumber;
		hashCode = 31 * hashCode + config.alt;
		hashCode = 31 * hashCode + config.semanticContext.hashCode();
		return hashCode;
	}
	equals(a, b) {
		if (a === b) return true;
		return a.state.stateNumber === b.state.stateNumber && a.alt === b.alt && a.semanticContext.equals(b.semanticContext);
	}
};
var ATNConfigSet = class {
	static {
		__name(this, "ATNConfigSet");
	}
	configLookup = new HashSet(KeyTypeEqualityComparer.instance);
	configs = [];
	uniqueAlt = 0;
	hasSemanticContext = false;
	dipsIntoOuterContext = false;
	fullCtx = false;
	readOnly = false;
	conflictingAlts = null;
	firstStopState;
	#cachedHashCode = -1;
	constructor(fullCtxOrOldSet) {
		if (fullCtxOrOldSet !== void 0) {
			if (typeof fullCtxOrOldSet === "boolean") this.fullCtx = fullCtxOrOldSet ?? true;
			else {
				const old = fullCtxOrOldSet;
				this.addAll(old.configs);
				this.uniqueAlt = old.uniqueAlt;
				this.conflictingAlts = old.conflictingAlts;
				this.hasSemanticContext = old.hasSemanticContext;
				this.dipsIntoOuterContext = old.dipsIntoOuterContext;
			}
		}
	}
	[Symbol.iterator]() {
		return this.configs[Symbol.iterator]();
	}
	add(config, mergeCache = null) {
		if (this.readOnly) throw new Error("This set is readonly");
		if (!this.firstStopState && config.state.constructor.stateType === ATNState.RULE_STOP) this.firstStopState = config;
		this.hasSemanticContext ||= config.semanticContext !== SemanticContext.NONE;
		this.dipsIntoOuterContext ||= config.reachesIntoOuterContext;
		const existing = this.configLookup.getOrAdd(config);
		if (existing === config) {
			this.#cachedHashCode = -1;
			this.configs.push(config);
			return;
		}
		const rootIsWildcard = !this.fullCtx;
		const merged = merge(existing.context, config.context, rootIsWildcard, mergeCache);
		existing.reachesIntoOuterContext ||= config.reachesIntoOuterContext;
		existing.precedenceFilterSuppressed ||= config.precedenceFilterSuppressed;
		existing.context = merged;
	}
	get elements() {
		return this.configs;
	}
	getAlts() {
		const alts = new BitSet();
		for (const config of this.configs) alts.set(config.alt);
		return alts;
	}
	getPredicates() {
		const preds = [];
		for (const config of this.configs) if (config.semanticContext !== SemanticContext.NONE) preds.push(config.semanticContext);
		return preds;
	}
	getStates() {
		const states = new HashSet();
		for (const config of this.configs) states.add(config.state);
		return states;
	}
	optimizeConfigs(interpreter) {
		if (this.readOnly) throw new Error("This set is readonly");
		if (this.configLookup.size === 0) return;
		for (const config of this.configs) config.context = interpreter.getCachedContext(config.context);
	}
	addAll(coll) {
		for (const config of coll) this.add(config);
		return false;
	}
	equals(other) {
		if (this === other) return true;
		if (this.fullCtx === other.fullCtx && this.uniqueAlt === other.uniqueAlt && this.conflictingAlts === other.conflictingAlts && this.hasSemanticContext === other.hasSemanticContext && this.dipsIntoOuterContext === other.dipsIntoOuterContext && equalArrays(this.configs, other.configs)) return true;
		return false;
	}
	hashCode() {
		if (this.#cachedHashCode === -1) this.#cachedHashCode = this.computeHashCode();
		return this.#cachedHashCode;
	}
	get length() {
		return this.configs.length;
	}
	isEmpty() {
		return this.configs.length === 0;
	}
	contains(item) {
		if (this.configLookup === null) throw new Error("This method is not implemented for readonly sets.");
		return this.configLookup.contains(item);
	}
	containsFast(item) {
		if (this.configLookup === null) throw new Error("This method is not implemented for readonly sets.");
		return this.configLookup.contains(item);
	}
	clear() {
		if (this.readOnly) throw new Error("This set is readonly");
		this.configs = [];
		this.#cachedHashCode = -1;
		this.configLookup = new HashSet(KeyTypeEqualityComparer.instance);
	}
	setReadonly(readOnly) {
		this.readOnly = readOnly;
		if (readOnly) this.configLookup = null;
	}
	toString() {
		return arrayToString(this.configs) + (this.hasSemanticContext ? ",hasSemanticContext=" + this.hasSemanticContext : "") + (this.uniqueAlt !== ATN.INVALID_ALT_NUMBER ? ",uniqueAlt=" + this.uniqueAlt : "") + (this.conflictingAlts !== null ? ",conflictingAlts=" + this.conflictingAlts : "") + (this.dipsIntoOuterContext ? ",dipsIntoOuterContext" : "");
	}
	computeHashCode() {
		let hash = MurmurHash.initialize();
		this.configs.forEach((config) => {
			hash = MurmurHash.update(hash, config.hashCode());
		});
		hash = MurmurHash.finish(hash, this.configs.length);
		return hash;
	}
};
var BasicState = class extends ATNState {
	static {
		__name(this, "BasicState");
	}
	static stateType = ATNState.BASIC;
};
var DecisionState = class extends ATNState {
	static {
		__name(this, "DecisionState");
	}
	decision = -1;
	nonGreedy = false;
};
var BlockStartState = class extends DecisionState {
	static {
		__name(this, "BlockStartState");
	}
	endState;
};
var BlockEndState = class extends ATNState {
	static {
		__name(this, "BlockEndState");
	}
	static stateType = ATNState.BLOCK_END;
	startState;
};
var LoopEndState = class extends ATNState {
	static {
		__name(this, "LoopEndState");
	}
	static stateType = ATNState.LOOP_END;
	loopBackState;
};
var RuleStartState = class extends ATNState {
	static {
		__name(this, "RuleStartState");
	}
	static stateType = ATNState.RULE_START;
	stopState;
	isLeftRecursiveRule = false;
};
var RuleStopState = class extends ATNState {
	static {
		__name(this, "RuleStopState");
	}
	static stateType = ATNState.RULE_STOP;
};
var TokensStartState = class extends DecisionState {
	static {
		__name(this, "TokensStartState");
	}
	static stateType = ATNState.TOKEN_START;
};
var PlusLoopbackState = class extends DecisionState {
	static {
		__name(this, "PlusLoopbackState");
	}
	static stateType = ATNState.PLUS_LOOP_BACK;
};
var StarLoopbackState = class extends ATNState {
	static {
		__name(this, "StarLoopbackState");
	}
	static stateType = ATNState.STAR_LOOP_BACK;
};
var StarLoopEntryState = class extends DecisionState {
	static {
		__name(this, "StarLoopEntryState");
	}
	static stateType = ATNState.STAR_LOOP_ENTRY;
	loopBackState;
	precedenceRuleDecision = false;
};
var PlusBlockStartState = class extends BlockStartState {
	static {
		__name(this, "PlusBlockStartState");
	}
	static stateType = ATNState.PLUS_BLOCK_START;
	loopBackState;
};
var StarBlockStartState = class extends BlockStartState {
	static {
		__name(this, "StarBlockStartState");
	}
	static stateType = ATNState.STAR_BLOCK_START;
};
var BasicBlockStartState = class extends BlockStartState {
	static {
		__name(this, "BasicBlockStartState");
	}
	static stateType = ATNState.BLOCK_START;
};
var AtomTransition = class extends Transition {
	static {
		__name(this, "AtomTransition");
	}
	labelValue;
	#label;
	constructor(target, label) {
		super(target);
		this.labelValue = label;
		this.#label = IntervalSet.of(label, label);
	}
	get label() {
		return this.#label;
	}
	get transitionType() {
		return Transition.ATOM;
	}
	matches(symbol) {
		return this.labelValue === symbol;
	}
	toString() {
		return this.labelValue.toString();
	}
};
var RuleTransition = class extends Transition {
	static {
		__name(this, "RuleTransition");
	}
	ruleIndex;
	precedence;
	followState;
	constructor(ruleStart, ruleIndex, precedence, followState) {
		super(ruleStart);
		this.ruleIndex = ruleIndex;
		this.precedence = precedence;
		this.followState = followState;
	}
	get isEpsilon() {
		return true;
	}
	get transitionType() {
		return Transition.RULE;
	}
	matches(_symbol, _minVocabSymbol, _maxVocabSymbol) {
		return false;
	}
};
var RangeTransition = class extends Transition {
	static {
		__name(this, "RangeTransition");
	}
	start;
	stop;
	#label = new IntervalSet();
	constructor(target, start, stop) {
		super(target);
		this.start = start;
		this.stop = stop;
		this.#label.addRange(start, stop);
	}
	get label() {
		return this.#label;
	}
	get transitionType() {
		return Transition.RANGE;
	}
	matches(symbol, _minVocabSymbol, _maxVocabSymbol) {
		return symbol >= this.start && symbol <= this.stop;
	}
	toString() {
		return "'" + String.fromCharCode(this.start) + "'..'" + String.fromCharCode(this.stop) + "'";
	}
};
var ActionTransition = class extends Transition {
	static {
		__name(this, "ActionTransition");
	}
	ruleIndex;
	actionIndex;
	isCtxDependent;
	constructor(target, ruleIndex, actionIndex, isCtxDependent) {
		super(target);
		this.ruleIndex = ruleIndex;
		this.actionIndex = actionIndex ?? -1;
		this.isCtxDependent = isCtxDependent ?? false;
	}
	get isEpsilon() {
		return true;
	}
	get transitionType() {
		return Transition.ACTION;
	}
	matches(_symbol, _minVocabSymbol, _maxVocabSymbol) {
		return false;
	}
	toString() {
		return "action_" + this.ruleIndex + ":" + this.actionIndex;
	}
};
var EpsilonTransition = class extends Transition {
	static {
		__name(this, "EpsilonTransition");
	}
	#outermostPrecedenceReturn;
	constructor(target, outermostPrecedenceReturn = -1) {
		super(target);
		this.#outermostPrecedenceReturn = outermostPrecedenceReturn;
	}
	get outermostPrecedenceReturn() {
		return this.#outermostPrecedenceReturn;
	}
	get isEpsilon() {
		return true;
	}
	get transitionType() {
		return Transition.EPSILON;
	}
	matches() {
		return false;
	}
	toString() {
		return "epsilon";
	}
};
var WildcardTransition = class extends Transition {
	static {
		__name(this, "WildcardTransition");
	}
	get transitionType() {
		return Transition.WILDCARD;
	}
	matches(symbol, minVocabSymbol, maxVocabSymbol) {
		return symbol >= minVocabSymbol && symbol <= maxVocabSymbol;
	}
	toString() {
		return ".";
	}
};
var AbstractPredicateTransition = class extends Transition {
	static {
		__name(this, "AbstractPredicateTransition");
	}
	constructor(target) {
		super(target);
	}
};
var PredicateTransition = class extends AbstractPredicateTransition {
	static {
		__name(this, "PredicateTransition");
	}
	ruleIndex;
	predIndex;
	isCtxDependent;
	constructor(target, ruleIndex, predIndex, isCtxDependent) {
		super(target);
		this.ruleIndex = ruleIndex;
		this.predIndex = predIndex;
		this.isCtxDependent = isCtxDependent;
	}
	get isEpsilon() {
		return true;
	}
	matches(_symbol, _minVocabSymbol, _maxVocabSymbol) {
		return false;
	}
	get transitionType() {
		return Transition.PREDICATE;
	}
	getPredicate() {
		return new SemanticContext.Predicate(this.ruleIndex, this.predIndex, this.isCtxDependent);
	}
	toString() {
		return "pred_" + this.ruleIndex + ":" + this.predIndex;
	}
};
var PrecedencePredicateTransition = class extends AbstractPredicateTransition {
	static {
		__name(this, "PrecedencePredicateTransition");
	}
	precedence;
	constructor(target, precedence) {
		super(target);
		this.precedence = precedence;
	}
	get isEpsilon() {
		return true;
	}
	matches(_symbol, _minVocabSymbol, _maxVocabSymbol) {
		return false;
	}
	getPredicate() {
		return new SemanticContext.PrecedencePredicate(this.precedence);
	}
	get transitionType() {
		return Transition.PRECEDENCE;
	}
	toString() {
		return this.precedence + " >= _p";
	}
};
var LexerActionType = {
	CHANNEL: 0,
	CUSTOM: 1,
	MODE: 2,
	MORE: 3,
	POP_MODE: 4,
	PUSH_MODE: 5,
	SKIP: 6,
	TYPE: 7
};
var LexerSkipAction = class _LexerSkipAction {
	static {
		__name(this, "LexerSkipAction");
	}
	static instance = new _LexerSkipAction();
	actionType;
	isPositionDependent = false;
	constructor() {
		this.actionType = LexerActionType.SKIP;
	}
	equals(obj) {
		return obj === this;
	}
	hashCode() {
		return LexerActionType.SKIP;
	}
	execute(lexer) {
		lexer.skip();
	}
	toString() {
		return "skip";
	}
};
var LexerChannelAction = class _LexerChannelAction {
	static {
		__name(this, "LexerChannelAction");
	}
	channel;
	actionType;
	isPositionDependent = false;
	cachedHashCode;
	constructor(channel) {
		this.actionType = LexerActionType.CHANNEL;
		this.channel = channel;
	}
	execute(lexer) {
		lexer.channel = this.channel;
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.actionType);
			hash = MurmurHash.update(hash, this.channel);
			this.cachedHashCode = MurmurHash.finish(hash, 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerChannelAction)) return false;
		return this.channel === other.channel;
	}
	toString() {
		return "channel(" + this.channel + ")";
	}
};
var LexerCustomAction = class _LexerCustomAction {
	static {
		__name(this, "LexerCustomAction");
	}
	ruleIndex;
	actionIndex;
	actionType;
	isPositionDependent = true;
	cachedHashCode;
	constructor(ruleIndex, actionIndex) {
		this.actionType = LexerActionType.CUSTOM;
		this.ruleIndex = ruleIndex;
		this.actionIndex = actionIndex;
	}
	execute(lexer) {
		lexer.action(null, this.ruleIndex, this.actionIndex);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.actionType);
			hash = MurmurHash.update(hash, this.ruleIndex);
			hash = MurmurHash.update(hash, this.actionIndex);
			this.cachedHashCode = MurmurHash.finish(hash, 3);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerCustomAction)) return false;
		return this.ruleIndex === other.ruleIndex && this.actionIndex === other.actionIndex;
	}
};
var LexerMoreAction = class _LexerMoreAction {
	static {
		__name(this, "LexerMoreAction");
	}
	static instance = new _LexerMoreAction();
	actionType;
	isPositionDependent = false;
	constructor() {
		this.actionType = LexerActionType.MORE;
	}
	equals(obj) {
		return obj === this;
	}
	hashCode() {
		return LexerActionType.MORE;
	}
	execute(lexer) {
		lexer.more();
	}
	toString() {
		return "more";
	}
};
var LexerTypeAction = class _LexerTypeAction {
	static {
		__name(this, "LexerTypeAction");
	}
	type;
	actionType;
	isPositionDependent = false;
	cachedHashCode;
	constructor(type) {
		this.actionType = LexerActionType.TYPE;
		this.type = type;
	}
	execute(lexer) {
		lexer.type = this.type;
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.actionType);
			hash = MurmurHash.update(hash, this.type);
			this.cachedHashCode = MurmurHash.finish(hash, 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerTypeAction)) return false;
		return this.type === other.type;
	}
	toString() {
		return "type(" + this.type + ")";
	}
};
var LexerPushModeAction = class _LexerPushModeAction {
	static {
		__name(this, "LexerPushModeAction");
	}
	mode;
	actionType;
	isPositionDependent = false;
	cachedHashCode;
	constructor(mode) {
		this.actionType = LexerActionType.PUSH_MODE;
		this.mode = mode;
	}
	execute(lexer) {
		lexer.pushMode(this.mode);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.actionType);
			hash = MurmurHash.update(hash, this.mode);
			this.cachedHashCode = MurmurHash.finish(hash, 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerPushModeAction)) return false;
		return this.mode === other.mode;
	}
	toString() {
		return "pushMode(" + this.mode + ")";
	}
};
var LexerPopModeAction = class _LexerPopModeAction {
	static {
		__name(this, "LexerPopModeAction");
	}
	static instance = new _LexerPopModeAction();
	actionType;
	isPositionDependent = false;
	constructor() {
		this.actionType = LexerActionType.POP_MODE;
	}
	equals(obj) {
		return obj === this;
	}
	hashCode() {
		return LexerActionType.POP_MODE;
	}
	execute(lexer) {
		lexer.popMode();
	}
	toString() {
		return "popMode";
	}
};
var LexerModeAction = class _LexerModeAction {
	static {
		__name(this, "LexerModeAction");
	}
	mode;
	actionType;
	isPositionDependent = false;
	cachedHashCode;
	constructor(mode) {
		this.actionType = LexerActionType.MODE;
		this.mode = mode;
	}
	execute(lexer) {
		lexer.mode = this.mode;
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.actionType);
			hash = MurmurHash.update(hash, this.mode);
			this.cachedHashCode = MurmurHash.finish(hash, 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerModeAction)) return false;
		return this.mode === other.mode;
	}
	toString() {
		return "mode(" + this.mode + ")";
	}
};
var ATNDeserializer = class _ATNDeserializer {
	static {
		__name(this, "ATNDeserializer");
	}
	static SERIALIZED_VERSION = 4;
	static stateTypeMapper = /* @__PURE__ */ new Map([
		[ATNState.INVALID_TYPE, void 0],
		[ATNState.BASIC, BasicState],
		[ATNState.RULE_START, RuleStartState],
		[ATNState.BLOCK_START, BasicBlockStartState],
		[ATNState.PLUS_BLOCK_START, PlusBlockStartState],
		[ATNState.STAR_BLOCK_START, StarBlockStartState],
		[ATNState.TOKEN_START, TokensStartState],
		[ATNState.RULE_STOP, RuleStopState],
		[ATNState.BLOCK_END, BlockEndState],
		[ATNState.STAR_LOOP_BACK, StarLoopbackState],
		[ATNState.STAR_LOOP_ENTRY, StarLoopEntryState],
		[ATNState.PLUS_LOOP_BACK, PlusLoopbackState],
		[ATNState.LOOP_END, LoopEndState]
	]);
	static lexerActionFactoryMapper = /* @__PURE__ */ new Map([
		[LexerActionType.CHANNEL, (data1) => {
			return new LexerChannelAction(data1);
		}],
		[LexerActionType.CUSTOM, (data1, data2) => {
			return new LexerCustomAction(data1, data2);
		}],
		[LexerActionType.MODE, (data1) => {
			return new LexerModeAction(data1);
		}],
		[LexerActionType.MORE, () => {
			return LexerMoreAction.instance;
		}],
		[LexerActionType.POP_MODE, () => {
			return LexerPopModeAction.instance;
		}],
		[LexerActionType.PUSH_MODE, (data1) => {
			return new LexerPushModeAction(data1);
		}],
		[LexerActionType.SKIP, () => {
			return LexerSkipAction.instance;
		}],
		[LexerActionType.TYPE, (data1) => {
			return new LexerTypeAction(data1);
		}]
	]);
	data = [];
	pos = 0;
	deserializationOptions;
	actionFactories;
	constructor(options) {
		if (!options) options = {
			readOnly: false,
			verifyATN: true,
			generateRuleBypassTransitions: false
		};
		this.deserializationOptions = options;
	}
	deserialize(data) {
		this.data = data;
		this.checkVersion();
		const atn = this.readATN();
		this.readStates(atn);
		this.readRules(atn);
		this.readModes(atn);
		const sets = [];
		this.readSets(atn, sets);
		this.readEdges(atn, sets);
		this.readDecisions(atn);
		this.readLexerActions(atn);
		this.markPrecedenceDecisions(atn);
		this.verifyATN(atn);
		if (this.deserializationOptions.generateRuleBypassTransitions && atn.grammarType === ATN.PARSER) {
			this.generateRuleBypassTransitions(atn);
			this.verifyATN(atn);
		}
		return atn;
	}
	checkVersion() {
		const version = this.data[this.pos++];
		if (version !== _ATNDeserializer.SERIALIZED_VERSION) throw new Error("Could not deserialize ATN with version " + version + " (expected " + _ATNDeserializer.SERIALIZED_VERSION + ").");
	}
	readATN() {
		return new ATN(this.data[this.pos++], this.data[this.pos++]);
	}
	readStates(atn) {
		let j;
		let stateNumber;
		const loopBackStateNumbers = [];
		const endStateNumbers = [];
		const stateCount = this.data[this.pos++];
		for (let i = 0; i < stateCount; i++) {
			const stateType = this.data[this.pos++];
			if (stateType === ATNState.INVALID_TYPE) {
				atn.addState(null);
				continue;
			}
			const ruleIndex = this.data[this.pos++];
			const s = this.stateFactory(stateType, ruleIndex);
			if (stateType === ATNState.LOOP_END) {
				const loopBackStateNumber = this.data[this.pos++];
				loopBackStateNumbers.push([s, loopBackStateNumber]);
			} else if (s instanceof BlockStartState) {
				const endStateNumber = this.data[this.pos++];
				endStateNumbers.push([s, endStateNumber]);
			}
			atn.addState(s);
		}
		for (j = 0; j < loopBackStateNumbers.length; j++) {
			const pair = loopBackStateNumbers[j];
			pair[0].loopBackState = atn.states[pair[1]] ?? void 0;
		}
		for (j = 0; j < endStateNumbers.length; j++) {
			const pair = endStateNumbers[j];
			pair[0].endState = atn.states[pair[1]];
		}
		const numNonGreedyStates = this.data[this.pos++];
		for (j = 0; j < numNonGreedyStates; j++) {
			stateNumber = this.data[this.pos++];
			atn.states[stateNumber].nonGreedy = true;
		}
		const numPrecedenceStates = this.data[this.pos++];
		for (j = 0; j < numPrecedenceStates; j++) {
			stateNumber = this.data[this.pos++];
			atn.states[stateNumber].isLeftRecursiveRule = true;
		}
	}
	readRules(atn) {
		let i;
		const ruleCount = this.data[this.pos++];
		if (atn.grammarType === ATN.LEXER) {
			atn.ruleToTokenType = new Array(ruleCount);
			atn.ruleToTokenType.fill(0);
		}
		atn.ruleToStartState = new Array(ruleCount);
		atn.ruleToStartState.fill(null);
		for (i = 0; i < ruleCount; i++) {
			const s = this.data[this.pos++];
			atn.ruleToStartState[i] = atn.states[s];
			if (atn.grammarType === ATN.LEXER) {
				const tokenType = this.data[this.pos++];
				atn.ruleToTokenType[i] = tokenType;
			}
		}
		atn.ruleToStopState = new Array(ruleCount);
		atn.ruleToStopState.fill(null);
		for (i = 0; i < atn.states.length; i++) {
			const state = atn.states[i];
			if (!(state instanceof RuleStopState)) continue;
			atn.ruleToStopState[state.ruleIndex] = state;
			atn.ruleToStartState[state.ruleIndex].stopState = state;
		}
	}
	readModes(atn) {
		const modeCount = this.data[this.pos++];
		for (let i = 0; i < modeCount; i++) {
			const s = this.data[this.pos++];
			atn.modeToStartState.push(atn.states[s]);
		}
	}
	readSets(atn, sets) {
		const m2 = this.data[this.pos++];
		for (let i = 0; i < m2; i++) {
			const intervalSet = new IntervalSet();
			sets.push(intervalSet);
			const n2 = this.data[this.pos++];
			if (this.data[this.pos++] !== 0) intervalSet.addOne(-1);
			for (let j = 0; j < n2; j++) {
				const i1 = this.data[this.pos++];
				const i2 = this.data[this.pos++];
				intervalSet.addRange(i1, i2);
			}
		}
	}
	readEdges(atn, sets) {
		let i;
		let j;
		let state;
		let trans;
		let target;
		const edgeCount = this.data[this.pos++];
		for (i = 0; i < edgeCount; i++) {
			const src = this.data[this.pos++];
			const trg = this.data[this.pos++];
			const ttype = this.data[this.pos++];
			const arg1 = this.data[this.pos++];
			const arg2 = this.data[this.pos++];
			const arg3 = this.data[this.pos++];
			trans = this.edgeFactory(atn, ttype, trg, arg1, arg2, arg3, sets);
			atn.states[src].addTransition(trans);
		}
		for (i = 0; i < atn.states.length; i++) {
			state = atn.states[i];
			for (j = 0; j < state.transitions.length; j++) {
				const t = state.transitions[j];
				if (!(t instanceof RuleTransition)) continue;
				let outermostPrecedenceReturn = -1;
				if (atn.ruleToStartState[t.target.ruleIndex].isLeftRecursiveRule) {
					if (t.precedence === 0) outermostPrecedenceReturn = t.target.ruleIndex;
				}
				trans = new EpsilonTransition(t.followState, outermostPrecedenceReturn);
				atn.ruleToStopState[t.target.ruleIndex].addTransition(trans);
			}
		}
		for (i = 0; i < atn.states.length; i++) {
			state = atn.states[i];
			if (state instanceof BlockStartState) {
				if (!state.endState) throw new Error("IllegalState");
				if (state.endState.startState) throw new Error("IllegalState");
				state.endState.startState = state;
			}
			if (state instanceof PlusLoopbackState) for (j = 0; j < state.transitions.length; j++) {
				target = state.transitions[j].target;
				if (target instanceof PlusBlockStartState) target.loopBackState = state;
			}
			else if (state instanceof StarLoopbackState) for (j = 0; j < state.transitions.length; j++) {
				target = state.transitions[j].target;
				if (target instanceof StarLoopEntryState) target.loopBackState = state;
			}
		}
	}
	readDecisions(atn) {
		const decisionCount = this.data[this.pos++];
		for (let i = 0; i < decisionCount; i++) {
			const s = this.data[this.pos++];
			const decState = atn.states[s];
			atn.decisionToState.push(decState);
			decState.decision = i;
		}
	}
	readLexerActions(atn) {
		if (atn.grammarType === ATN.LEXER) {
			const count = this.data[this.pos++];
			atn.lexerActions = [];
			for (let i = 0; i < count; i++) {
				const actionType = this.data[this.pos++];
				const data1 = this.data[this.pos++];
				const data2 = this.data[this.pos++];
				atn.lexerActions.push(this.lexerActionFactory(actionType, data1, data2));
			}
		}
	}
	generateRuleBypassTransitions(atn) {
		let i;
		const count = atn.ruleToStartState.length;
		for (i = 0; i < count; i++) atn.ruleToTokenType[i] = atn.maxTokenType + i + 1;
		for (i = 0; i < count; i++) this.generateRuleBypassTransition(atn, i);
	}
	generateRuleBypassTransition(atn, idx) {
		let i;
		let state;
		const bypassStart = new BasicBlockStartState();
		bypassStart.ruleIndex = idx;
		atn.addState(bypassStart);
		const bypassStop = new BlockEndState();
		bypassStop.ruleIndex = idx;
		atn.addState(bypassStop);
		bypassStart.endState = bypassStop;
		atn.defineDecisionState(bypassStart);
		bypassStop.startState = bypassStart;
		let excludeTransition = null;
		let endState = null;
		if (atn.ruleToStartState[idx].isLeftRecursiveRule) {
			endState = null;
			for (i = 0; i < atn.states.length; i++) {
				state = atn.states[i];
				if (this.stateIsEndStateFor(state, idx)) {
					endState = state;
					excludeTransition = state.loopBackState.transitions[0];
					break;
				}
			}
			if (excludeTransition === null) throw new Error("Couldn't identify final state of the precedence rule prefix section.");
		} else endState = atn.ruleToStopState[idx];
		for (i = 0; i < atn.states.length; i++) {
			state = atn.states[i];
			for (const transition of state.transitions) {
				if (transition === excludeTransition) continue;
				if (transition.target === endState) transition.target = bypassStop;
			}
		}
		const ruleToStartState = atn.ruleToStartState[idx];
		while (ruleToStartState.transitions.length > 0) {
			const transition = ruleToStartState.removeTransition(ruleToStartState.transitions.length - 1);
			bypassStart.addTransition(transition);
		}
		atn.ruleToStartState[idx].addTransition(new EpsilonTransition(bypassStart));
		if (endState) bypassStop.addTransition(new EpsilonTransition(endState));
		const matchState = new BasicState();
		atn.addState(matchState);
		matchState.addTransition(new AtomTransition(bypassStop, atn.ruleToTokenType[idx]));
		bypassStart.addTransition(new EpsilonTransition(matchState));
	}
	stateIsEndStateFor(state, idx) {
		if (state.ruleIndex !== idx) return null;
		if (!(state instanceof StarLoopEntryState)) return null;
		const maybeLoopEndState = state.transitions[state.transitions.length - 1].target;
		if (!(maybeLoopEndState instanceof LoopEndState)) return null;
		if (maybeLoopEndState.epsilonOnlyTransitions && maybeLoopEndState.transitions[0].target instanceof RuleStopState) return state;
		else return null;
	}
	markPrecedenceDecisions(atn) {
		for (const state of atn.states) {
			if (!(state instanceof StarLoopEntryState)) continue;
			if (atn.ruleToStartState[state.ruleIndex].isLeftRecursiveRule) {
				const maybeLoopEndState = state.transitions[state.transitions.length - 1].target;
				if (maybeLoopEndState instanceof LoopEndState) {
					if (maybeLoopEndState.epsilonOnlyTransitions && maybeLoopEndState.transitions[0].target instanceof RuleStopState) state.precedenceRuleDecision = true;
				}
			}
		}
	}
	verifyATN(atn) {
		if (!this.deserializationOptions.verifyATN) return;
		for (const state of atn.states) {
			if (state === null) continue;
			this.checkCondition(state.epsilonOnlyTransitions || state.transitions.length <= 1);
			if (state instanceof PlusBlockStartState) this.checkCondition(state.loopBackState !== null);
			else if (state instanceof StarLoopEntryState) {
				this.checkCondition(state.loopBackState !== null);
				this.checkCondition(state.transitions.length === 2);
				if (state.transitions[0].target instanceof StarBlockStartState) {
					this.checkCondition(state.transitions[1].target instanceof LoopEndState);
					this.checkCondition(!state.nonGreedy);
				} else if (state.transitions[0].target instanceof LoopEndState) {
					this.checkCondition(state.transitions[1].target instanceof StarBlockStartState);
					this.checkCondition(state.nonGreedy);
				} else throw new Error("IllegalState");
			} else if (state instanceof StarLoopbackState) {
				this.checkCondition(state.transitions.length === 1);
				this.checkCondition(state.transitions[0].target instanceof StarLoopEntryState);
			} else if (state instanceof LoopEndState) this.checkCondition(state.loopBackState !== null);
			else if (state instanceof RuleStartState) this.checkCondition(state.stopState !== null);
			else if (state instanceof BlockStartState) this.checkCondition(state.endState !== null);
			else if (state instanceof BlockEndState) this.checkCondition(state.startState !== null);
			else if (state instanceof DecisionState) this.checkCondition(state.transitions.length <= 1 || state.decision >= 0);
			else this.checkCondition(state.transitions.length <= 1 || state instanceof RuleStopState);
		}
	}
	checkCondition(condition, message) {
		if (!condition) {
			if (message === void 0 || message === null) message = "IllegalState";
			throw message;
		}
	}
	edgeFactory(atn, type, trg, arg1, arg2, arg3, sets) {
		const target = atn.states[trg];
		switch (type) {
			case Transition.EPSILON: return new EpsilonTransition(target);
			case Transition.RANGE: return arg3 !== 0 ? new RangeTransition(target, Token.EOF, arg2) : new RangeTransition(target, arg1, arg2);
			case Transition.RULE: return new RuleTransition(atn.states[arg1], arg2, arg3, target);
			case Transition.PREDICATE: return new PredicateTransition(target, arg1, arg2, arg3 !== 0);
			case Transition.PRECEDENCE: return new PrecedencePredicateTransition(target, arg1);
			case Transition.ATOM: return arg3 !== 0 ? new AtomTransition(target, Token.EOF) : new AtomTransition(target, arg1);
			case Transition.ACTION: return new ActionTransition(target, arg1, arg2, arg3 !== 0);
			case Transition.SET: return new SetTransition(target, sets[arg1]);
			case Transition.NOT_SET: return new NotSetTransition(target, sets[arg1]);
			case Transition.WILDCARD: return new WildcardTransition(target);
			default: throw new Error("The specified transition type: " + type + " is not valid.");
		}
	}
	stateFactory(type, ruleIndex) {
		const ctor = _ATNDeserializer.stateTypeMapper.get(type);
		if (!ctor) throw new Error("The specified state type " + type + " is not valid.");
		const s = new ctor();
		s.ruleIndex = ruleIndex;
		return s;
	}
	lexerActionFactory(type, data1, data2) {
		const factory = _ATNDeserializer.lexerActionFactoryMapper.get(type);
		if (!factory) throw new Error("The specified lexer action type " + type + " is not valid.");
		return factory(data1, data2);
	}
};
var OrderedHashMap = class _OrderedHashMap extends HashMap {
	static {
		__name(this, "OrderedHashMap");
	}
	#keys = [];
	clear() {
		super.clear();
		this.#keys = [];
	}
	get(key) {
		return super.get(key);
	}
	set(key, value) {
		const result = super.set(key, value);
		if (result === void 0) this.#keys.push(key);
		return result;
	}
	setIfAbsent(key, value) {
		const result = super.setIfAbsent(key, value);
		if (result === void 0) this.#keys.push(key);
		return result;
	}
	values() {
		return { [Symbol.iterator]: () => {
			let index = 0;
			return { next: /* @__PURE__ */ __name(() => {
				if (index < this.#keys.length) return {
					done: false,
					value: super.get(this.#keys[index++])
				};
				return {
					done: true,
					value: void 0
				};
			}, "next") };
		} };
	}
	keys() {
		return this.#keys[Symbol.iterator]();
	}
	equals(o) {
		if (!(o instanceof _OrderedHashMap)) return false;
		return super.equals(o);
	}
};
var ATNSerializer = class _ATNSerializer {
	static {
		__name(this, "ATNSerializer");
	}
	atn;
	data = [];
	sets = new OrderedHashMap(ObjectEqualityComparator.instance);
	nonGreedyStates = [];
	precedenceStates = [];
	constructor(atn) {
		this.atn = atn;
	}
	static getSerialized(atn) {
		return new _ATNSerializer(atn).serialize();
	}
	static serializeSets(data, sets) {
		data.push(sets.length);
		for (const set of sets) {
			const containsEof = set.contains(Token.EOF);
			const intervals = [...set];
			if (containsEof && intervals[0].stop === Token.EOF) data.push(intervals.length - 1);
			else data.push(intervals.length);
			data.push(containsEof ? 1 : 0);
			for (const interval of intervals) {
				if (interval.start === Token.EOF) {
					if (interval.stop === Token.EOF) continue;
					else data.push(0);
				} else data.push(interval.start);
				data.push(interval.stop);
			}
		}
	}
	serialize() {
		this.addPreamble();
		const edgeCount = this.addEdges();
		this.addNonGreedyStates();
		this.addPrecedenceStates();
		this.addRuleStatesAndLexerTokenTypes();
		this.addModeStartStates();
		const setIndices = this.addSets();
		this.addEdges(edgeCount, setIndices);
		this.addDecisionStartStates();
		this.addLexerActions();
		return this.data;
	}
	addPreamble() {
		this.data.push(ATNDeserializer.SERIALIZED_VERSION);
		this.data.push(this.atn.grammarType);
		this.data.push(this.atn.maxTokenType);
	}
	addLexerActions() {
		if (this.atn.grammarType === ATN.LEXER) {
			this.data.push(this.atn.lexerActions.length);
			for (const action of this.atn.lexerActions) {
				this.data.push(action.actionType);
				switch (action.actionType) {
					case LexerActionType.CHANNEL: {
						const channel = action.channel;
						this.data.push(channel);
						this.data.push(0);
						break;
					}
					case LexerActionType.CUSTOM: {
						const ruleIndex = action.ruleIndex;
						const actionIndex = action.actionIndex;
						this.data.push(ruleIndex);
						this.data.push(actionIndex);
						break;
					}
					case LexerActionType.MODE: {
						const mode = action.mode;
						this.data.push(mode);
						this.data.push(0);
						break;
					}
					case LexerActionType.MORE:
						this.data.push(0);
						this.data.push(0);
						break;
					case LexerActionType.POP_MODE:
						this.data.push(0);
						this.data.push(0);
						break;
					case LexerActionType.PUSH_MODE: {
						const mode = action.mode;
						this.data.push(mode);
						this.data.push(0);
						break;
					}
					case LexerActionType.SKIP:
						this.data.push(0);
						this.data.push(0);
						break;
					case LexerActionType.TYPE: {
						const type = action.type;
						this.data.push(type);
						this.data.push(0);
						break;
					}
					default: throw new Error(`The specified lexer action type ${action.actionType} is not valid.`);
				}
			}
		}
	}
	addDecisionStartStates() {
		this.data.push(this.atn.decisionToState.length);
		for (const decStartState of this.atn.decisionToState) this.data.push(decStartState.stateNumber);
	}
	addEdges(...args) {
		switch (args.length) {
			case 0: {
				let edgeCount = 0;
				this.data.push(this.atn.states.length);
				for (const s of this.atn.states) {
					if (s === null) {
						this.data.push(ATNState.INVALID_TYPE);
						continue;
					}
					const stateType = s.constructor.stateType;
					if (s instanceof DecisionState && s.nonGreedy) this.nonGreedyStates.push(s.stateNumber);
					if (s instanceof RuleStartState && s.isLeftRecursiveRule) this.precedenceStates.push(s.stateNumber);
					this.data.push(stateType);
					this.data.push(s.ruleIndex);
					if (s.constructor.stateType === ATNState.LOOP_END) this.data.push(s.loopBackState.stateNumber);
					else if (s instanceof BlockStartState) this.data.push(s.endState.stateNumber);
					if (s.constructor.stateType !== ATNState.RULE_STOP) edgeCount += s.transitions.length;
					for (const t of s.transitions) {
						const edgeType = t.transitionType;
						if (edgeType === Transition.SET || edgeType === Transition.NOT_SET) {
							const st = t;
							this.sets.set(st.set, true);
						}
					}
				}
				return edgeCount;
			}
			case 2: {
				const [edgeCount, setIndices] = args;
				this.data.push(edgeCount);
				for (const s of this.atn.states) {
					if (s === null) continue;
					if (s.constructor.stateType === ATNState.RULE_STOP) continue;
					for (const t of s.transitions) {
						if (this.atn.states[t.target.stateNumber] === null) throw new Error("Cannot serialize a transition to a removed state.");
						const src = s.stateNumber;
						let trg = t.target.stateNumber;
						const edgeType = t.transitionType;
						let arg1 = 0;
						let arg2 = 0;
						let arg3 = 0;
						switch (edgeType) {
							case Transition.RULE:
								trg = t.followState.stateNumber;
								arg1 = t.target.stateNumber;
								arg2 = t.ruleIndex;
								arg3 = t.precedence;
								break;
							case Transition.PRECEDENCE:
								arg1 = t.precedence;
								break;
							case Transition.PREDICATE: {
								const pt = t;
								arg1 = pt.ruleIndex;
								arg2 = pt.predIndex;
								arg3 = pt.isCtxDependent ? 1 : 0;
								break;
							}
							case Transition.RANGE:
								arg1 = t.start;
								arg2 = t.stop;
								if (arg1 === Token.EOF) {
									arg1 = 0;
									arg3 = 1;
								}
								break;
							case Transition.ATOM:
								arg1 = t.labelValue;
								if (arg1 === Token.EOF) {
									arg1 = 0;
									arg3 = 1;
								}
								break;
							case Transition.ACTION: {
								const at = t;
								arg1 = at.ruleIndex;
								arg2 = at.actionIndex;
								arg3 = at.isCtxDependent ? 1 : 0;
								break;
							}
							case Transition.SET:
								arg1 = setIndices.get(t.set);
								break;
							case Transition.NOT_SET:
								arg1 = setIndices.get(t.set);
								break;
							case Transition.WILDCARD:
						}
						this.data.push(src);
						this.data.push(trg);
						this.data.push(edgeType);
						this.data.push(arg1);
						this.data.push(arg2);
						this.data.push(arg3);
					}
				}
				break;
			}
			default: throw new Error("Invalid number of arguments");
		}
	}
	addSets() {
		_ATNSerializer.serializeSets(this.data, [...this.sets.keys()]);
		const setIndices = new HashMap();
		let setIndex = 0;
		for (const s of this.sets.keys()) setIndices.set(s, setIndex++);
		return setIndices;
	}
	addModeStartStates() {
		const modeCount = this.atn.modeToStartState.length;
		this.data.push(modeCount);
		if (modeCount > 0) for (const modeStartState of this.atn.modeToStartState) this.data.push(modeStartState.stateNumber);
	}
	addRuleStatesAndLexerTokenTypes() {
		const ruleCount = this.atn.ruleToStartState.length;
		this.data.push(ruleCount);
		for (let r = 0; r < ruleCount; r++) {
			const ruleStartState = this.atn.ruleToStartState[r];
			this.data.push(ruleStartState.stateNumber);
			if (this.atn.grammarType === ATN.LEXER) this.data.push(this.atn.ruleToTokenType[r]);
		}
	}
	addPrecedenceStates() {
		this.data.push(this.precedenceStates.length);
		for (const state of this.precedenceStates) this.data.push(state);
	}
	addNonGreedyStates() {
		this.data.push(this.nonGreedyStates.length);
		for (const state of this.nonGreedyStates) this.data.push(state);
	}
};
var DFAState = class _DFAState {
	static {
		__name(this, "DFAState");
	}
	stateNumber = -1;
	configs;
	edges = [];
	isAcceptState = false;
	prediction = -1;
	lexerActionExecutor = null;
	requiresFullContext = false;
	predicates = null;
	constructor(configs) {
		if (configs) this.configs = configs;
	}
	static fromState(stateNumber) {
		const result = new _DFAState();
		result.stateNumber = stateNumber;
		return result;
	}
	static fromConfigs(configs) {
		return new _DFAState(configs);
	}
	static hashCode(state) {
		return state.configs.hashCode();
	}
	static equals(a, b) {
		return a.configs.equals(b.configs);
	}
	getAltSet() {
		const alts = /* @__PURE__ */ new Set();
		for (const config of this.configs) alts.add(config.alt);
		if (alts.size === 0) return null;
		return alts;
	}
	toString() {
		let buf = "";
		buf += this.stateNumber;
		buf += ":";
		buf += this.configs ? this.configs.toString() : "";
		if (this.isAcceptState) {
			buf += "=>";
			if (this.predicates) buf += arrayToString(this.predicates);
			else buf += this.prediction;
		}
		return buf.toString();
	}
};
var ATNSimulator = class {
	static {
		__name(this, "ATNSimulator");
	}
	static ERROR = DFAState.fromState(0x7fffffff);
	atn;
	sharedContextCache;
	constructor(atn, sharedContextCache) {
		this.atn = atn;
		this.sharedContextCache = sharedContextCache;
		return this;
	}
	getCachedContext(context) {
		if (!this.sharedContextCache) return context;
		const visited = new HashMap(ObjectEqualityComparator.instance);
		return getCachedPredictionContext(context, this.sharedContextCache, visited);
	}
};
var CodePointTransitions = class _CodePointTransitions {
	static {
		__name(this, "CodePointTransitions");
	}
	static createWithCodePoint(target, codePoint) {
		return _CodePointTransitions.createWithCodePointRange(target, codePoint, codePoint);
	}
	static createWithCodePointRange(target, codePointFrom, codePointTo) {
		return codePointFrom === codePointTo ? new AtomTransition(target, codePointFrom) : new RangeTransition(target, codePointFrom, codePointTo);
	}
};
var DecisionInfo = class {
	static {
		__name(this, "DecisionInfo");
	}
	decision = 0;
	invocations = 0;
	timeInPrediction = 0;
	sllTotalLook = 0;
	sllMinLook = 0;
	sllMaxLook = 0;
	sllMaxLookEvent;
	llTotalLook = 0;
	llMinLook = 0;
	llMaxLook = 0;
	llMaxLookEvent;
	contextSensitivities;
	errors;
	ambiguities;
	predicateEvals;
	sllATNTransitions = 0;
	sllDFATransitions = 0;
	llFallback = 0;
	llATNTransitions = 0;
	llDFATransitions = 0;
	constructor(decision) {
		this.decision = decision;
		this.contextSensitivities = [];
		this.errors = [];
		this.ambiguities = [];
		this.predicateEvals = [];
	}
	toString() {
		return "{decision=" + this.decision + ", contextSensitivities=" + this.contextSensitivities.length + ", errors=" + this.errors.length + ", ambiguities=" + this.ambiguities.length + ", sllLookahead=" + this.sllTotalLook + ", sllATNTransitions=" + this.sllATNTransitions + ", sllDFATransitions=" + this.sllDFATransitions + ", llFallback=" + this.llFallback + ", llLookahead=" + this.llTotalLook + ", llATNTransitions=" + this.llATNTransitions + "}";
	}
};
var LexerATNConfig = class _LexerATNConfig extends ATNConfig {
	static {
		__name(this, "LexerATNConfig");
	}
	lexerActionExecutor;
	passedThroughNonGreedyDecision;
	constructor(config, state, context, lexerActionExecutor) {
		super(config, state, context ?? config.context, context ? SemanticContext.NONE : config.semanticContext);
		this.lexerActionExecutor = context ? lexerActionExecutor : config.lexerActionExecutor ?? null;
		this.passedThroughNonGreedyDecision = _LexerATNConfig.checkNonGreedyDecision(config, this.state);
		return this;
	}
	static createWithExecutor(config, state, lexerActionExecutor) {
		return new _LexerATNConfig(config, state, config.context, lexerActionExecutor);
	}
	static createWithConfig(state, config, context) {
		return new _LexerATNConfig(config, state, context ?? null, config.lexerActionExecutor);
	}
	static createWithContext(state, alt, context) {
		return new _LexerATNConfig({ alt }, state, context, null);
	}
	static checkNonGreedyDecision(source, target) {
		return source.passedThroughNonGreedyDecision || "nonGreedy" in target && target.nonGreedy;
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hashCode = MurmurHash.initialize(7);
			hashCode = MurmurHash.update(hashCode, this.state.stateNumber);
			hashCode = MurmurHash.update(hashCode, this.alt);
			hashCode = MurmurHash.updateFromComparable(hashCode, this.context);
			hashCode = MurmurHash.updateFromComparable(hashCode, this.semanticContext);
			hashCode = MurmurHash.update(hashCode, this.passedThroughNonGreedyDecision ? 1 : 0);
			hashCode = MurmurHash.updateFromComparable(hashCode, this.lexerActionExecutor);
			hashCode = MurmurHash.finish(hashCode, 6);
			this.cachedHashCode = hashCode;
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		return this.passedThroughNonGreedyDecision === other.passedThroughNonGreedyDecision && (this.lexerActionExecutor && other.lexerActionExecutor ? this.lexerActionExecutor.equals(other.lexerActionExecutor) : !other.lexerActionExecutor) && super.equals(other);
	}
};
var BaseErrorListener = class {
	static {
		__name(this, "BaseErrorListener");
	}
	syntaxError(recognizer, offendingSymbol, line, column, msg, e) {}
	reportAmbiguity(recognizer, dfa, startIndex, stopIndex, exact, ambigAlts, configs) {}
	reportAttemptingFullContext(recognizer, dfa, startIndex, stopIndex, conflictingAlts, configs) {}
	reportContextSensitivity(recognizer, dfa, startIndex, stopIndex, prediction, configs) {}
};
var ConsoleErrorListener = class _ConsoleErrorListener extends BaseErrorListener {
	static {
		__name(this, "ConsoleErrorListener");
	}
	static instance = new _ConsoleErrorListener();
	syntaxError(recognizer, offendingSymbol, line, charPositionInLine, msg, _e) {
		console.error("line " + line + ":" + charPositionInLine + " " + msg);
	}
};
var ProxyErrorListener = class extends BaseErrorListener {
	constructor(delegates) {
		super();
		this.delegates = delegates;
		return this;
	}
	static {
		__name(this, "ProxyErrorListener");
	}
	syntaxError(recognizer, offendingSymbol, line, column, msg, e) {
		this.delegates.forEach((d) => {
			d.syntaxError(recognizer, offendingSymbol, line, column, msg, e);
		});
	}
	reportAmbiguity(recognizer, dfa, startIndex, stopIndex, exact, ambigAlts, configs) {
		this.delegates.forEach((d) => {
			d.reportAmbiguity(recognizer, dfa, startIndex, stopIndex, exact, ambigAlts, configs);
		});
	}
	reportAttemptingFullContext(recognizer, dfa, startIndex, stopIndex, conflictingAlts, configs) {
		this.delegates.forEach((d) => {
			d.reportAttemptingFullContext(recognizer, dfa, startIndex, stopIndex, conflictingAlts, configs);
		});
	}
	reportContextSensitivity(recognizer, dfa, startIndex, stopIndex, prediction, configs) {
		this.delegates.forEach((d) => {
			d.reportContextSensitivity(recognizer, dfa, startIndex, stopIndex, prediction, configs);
		});
	}
};
var Recognizer = class _Recognizer {
	static {
		__name(this, "Recognizer");
	}
	static EOF = -1;
	static tokenTypeMapCache = /* @__PURE__ */ new Map();
	static ruleIndexMapCache = /* @__PURE__ */ new Map();
	interpreter;
	listeners = [ConsoleErrorListener.instance];
	stateNumber = -1;
	checkVersion(toolVersion) {
		if ("4.13.1" !== toolVersion) console.error("ANTLR runtime and generated code versions disagree: 4.13.1!=" + toolVersion);
	}
	addErrorListener(listener) {
		this.listeners.push(listener);
	}
	removeErrorListeners() {
		this.listeners = [];
	}
	removeErrorListener(listener) {
		for (let i = 0; i < this.listeners.length; i++) if (this.listeners[i] === listener) {
			this.listeners.splice(i, 1);
			return;
		}
	}
	getErrorListeners() {
		return this.listeners;
	}
	getTokenTypeMap() {
		const vocabulary = this.vocabulary;
		let result = _Recognizer.tokenTypeMapCache.get(vocabulary);
		if (!result) {
			result = /* @__PURE__ */ new Map();
			for (let i = 0; i <= this.atn.maxTokenType; i++) {
				const literalName = vocabulary.getLiteralName(i);
				if (literalName) result.set(literalName, i);
				const symbolicName = vocabulary.getSymbolicName(i);
				if (symbolicName) result.set(symbolicName, i);
			}
			result.set("EOF", Token.EOF);
			_Recognizer.tokenTypeMapCache.set(vocabulary, result);
		}
		return result;
	}
	getRuleIndexMap() {
		const ruleNames = this.ruleNames;
		let result = _Recognizer.ruleIndexMapCache.get(ruleNames);
		if (!result) {
			result = /* @__PURE__ */ new Map();
			ruleNames.forEach((ruleName, idx) => {
				return result.set(ruleName, idx);
			});
			_Recognizer.ruleIndexMapCache.set(ruleNames, result);
		}
		return result;
	}
	getTokenType(tokenName) {
		const ttype = this.getTokenTypeMap().get(tokenName);
		if (ttype) return ttype;
		return Token.INVALID_TYPE;
	}
	getErrorHeader(e) {
		const line = e.offendingToken?.line;
		const column = e.offendingToken?.column;
		return "line " + line + ":" + column;
	}
	get errorListenerDispatch() {
		return new ProxyErrorListener(this.listeners);
	}
	sempred(_localctx, _ruleIndex, _actionIndex) {
		return true;
	}
	precpred(_localctx, _precedence) {
		return true;
	}
	action(_localctx, _ruleIndex, _actionIndex) {}
	get atn() {
		return this.interpreter.atn;
	}
	get state() {
		return this.stateNumber;
	}
	set state(state) {
		this.stateNumber = state;
	}
	getParseInfo() {}
};
var CommonTokenFactory = class _CommonTokenFactory {
	static {
		__name(this, "CommonTokenFactory");
	}
	static DEFAULT = new _CommonTokenFactory();
	copyText = false;
	constructor(copyText) {
		this.copyText = copyText ?? false;
	}
	create(source, type, text, channel, start, stop, line, column) {
		const t = CommonToken.fromSource(source, type, channel, start, stop);
		t.line = line;
		t.column = column;
		if (text) t.text = text;
		else if (this.copyText && source[1] !== null) t.text = source[1].getTextFromRange(start, stop);
		return t;
	}
};
var RecognitionException = class _RecognitionException extends Error {
	static {
		__name(this, "RecognitionException");
	}
	ctx;
	offendingToken = null;
	offendingState = -1;
	recognizer;
	input;
	constructor(params) {
		super(params.message);
		if (Error.captureStackTrace) Error.captureStackTrace(this, _RecognitionException);
		this.message = params.message;
		this.recognizer = params.recognizer;
		this.input = params.input;
		this.ctx = params.ctx;
		if (this.recognizer !== null) this.offendingState = this.recognizer.state;
	}
	getExpectedTokens() {
		if (this.recognizer !== null && this.ctx !== null) return this.recognizer.atn.getExpectedTokens(this.offendingState, this.ctx);
		else return null;
	}
	toString() {
		return this.message;
	}
};
var LexerNoViableAltException = class extends RecognitionException {
	static {
		__name(this, "LexerNoViableAltException");
	}
	startIndex;
	deadEndConfigs;
	constructor(lexer, input, startIndex, deadEndConfigs) {
		super({
			message: "",
			recognizer: lexer,
			input,
			ctx: null
		});
		this.startIndex = startIndex;
		this.deadEndConfigs = deadEndConfigs;
	}
	toString() {
		let symbol = "";
		if (this.input && this.startIndex >= 0 && this.startIndex < this.input.size) symbol = this.input.getTextFromRange(this.startIndex, this.startIndex);
		return `LexerNoViableAltException(${symbol})`;
	}
};
var Lexer = class _Lexer extends Recognizer {
	static {
		__name(this, "Lexer");
	}
	static DEFAULT_MODE = 0;
	static MORE = -2;
	static SKIP = -3;
	static DEFAULT_TOKEN_CHANNEL = Token.DEFAULT_CHANNEL;
	static HIDDEN = Token.HIDDEN_CHANNEL;
	options = {
		minDFAEdge: 0,
		maxDFAEdge: 256,
		minCodePoint: 0,
		maxCodePoint: 1114111
	};
	tokenStartCharIndex = -1;
	channel = 0;
	type = 0;
	mode = _Lexer.DEFAULT_MODE;
	currentTokenColumn = 0;
	currentTokenStartLine = 0;
	input;
	token = null;
	hitEOF = false;
	factory;
	#modeStack = [];
	#text;
	constructor(input, options) {
		super();
		this.options = {
			...this.options,
			...options
		};
		this.input = input;
		this.factory = CommonTokenFactory.DEFAULT;
	}
	reset(seekBack = true) {
		if (seekBack) this.input.seek(0);
		this.token = null;
		this.type = Token.INVALID_TYPE;
		this.channel = Token.DEFAULT_CHANNEL;
		this.tokenStartCharIndex = -1;
		this.currentTokenColumn = -1;
		this.currentTokenStartLine = -1;
		this.#text = void 0;
		this.hitEOF = false;
		this.mode = _Lexer.DEFAULT_MODE;
		this.#modeStack = [];
		this.interpreter.reset();
	}
	nextToken() {
		if (this.input === null) throw new Error("nextToken requires a non-null input stream.");
		const tokenStartMarker = this.input.mark();
		try {
			while (true) {
				if (this.hitEOF) {
					this.emitEOF();
					return this.token;
				}
				this.token = null;
				this.channel = Token.DEFAULT_CHANNEL;
				this.tokenStartCharIndex = this.input.index;
				this.currentTokenColumn = this.interpreter.column;
				this.currentTokenStartLine = this.interpreter.line;
				this.#text = void 0;
				let continueOuter = false;
				while (true) {
					this.type = Token.INVALID_TYPE;
					let ttype = _Lexer.SKIP;
					try {
						ttype = this.interpreter.match(this.input, this.mode);
					} catch (e) {
						if (e instanceof LexerNoViableAltException) {
							this.notifyListeners(e);
							this.recover(e);
						} else throw e;
					}
					if (this.input.LA(1) === Token.EOF) this.hitEOF = true;
					if (this.type === Token.INVALID_TYPE) this.type = ttype;
					if (this.type === _Lexer.SKIP) {
						continueOuter = true;
						break;
					}
					if (this.type !== _Lexer.MORE) break;
				}
				if (continueOuter) continue;
				if (this.token === null) this.emit();
				return this.token;
			}
		} finally {
			this.input.release(tokenStartMarker);
		}
	}
	skip() {
		this.type = _Lexer.SKIP;
	}
	more() {
		this.type = _Lexer.MORE;
	}
	pushMode(m2) {
		if (LexerATNSimulator.debug) console.log("pushMode " + m2);
		this.#modeStack.push(this.mode);
		this.mode = m2;
	}
	popMode() {
		if (this.#modeStack.length === 0) throw new Error("Empty Stack");
		if (LexerATNSimulator.debug) console.log("popMode back to " + this.#modeStack.slice(0, -1));
		this.mode = this.#modeStack.pop();
		return this.mode;
	}
	get modeStack() {
		return this.#modeStack;
	}
	emitToken(token) {
		this.token = token;
	}
	emit() {
		const t = this.factory.create([this, this.input], this.type, this.#text, this.channel, this.tokenStartCharIndex, this.getCharIndex() - 1, this.currentTokenStartLine, this.currentTokenColumn);
		this.emitToken(t);
		return t;
	}
	emitEOF() {
		const eof = this.factory.create([this, this.input], Token.EOF, void 0, Token.DEFAULT_CHANNEL, this.input.index, this.input.index - 1, this.line, this.column);
		this.emitToken(eof);
		return eof;
	}
	getCharIndex() {
		return this.input.index;
	}
	getAllTokens() {
		const tokens = [];
		let t = this.nextToken();
		while (t.type !== Token.EOF) {
			tokens.push(t);
			t = this.nextToken();
		}
		return tokens;
	}
	notifyListeners(e) {
		const start = this.tokenStartCharIndex;
		const stop = this.input.index;
		const text = this.input.getTextFromRange(start, stop);
		const msg = "token recognition error at: '" + this.getErrorDisplay(text) + "'";
		this.errorListenerDispatch.syntaxError(this, null, this.currentTokenStartLine, this.currentTokenColumn, msg, e);
	}
	getErrorDisplay(s) {
		return s;
	}
	getErrorDisplayForChar(c) {
		if (c.charCodeAt(0) === Token.EOF) return "<EOF>";
		if (c === "\n") return "\\n";
		if (c === "	") return "\\t";
		if (c === "\r") return "\\r";
		return c;
	}
	getCharErrorDisplay(c) {
		return "'" + this.getErrorDisplayForChar(c) + "'";
	}
	recover(re) {
		if (this.input.LA(1) !== Token.EOF) {
			if (re instanceof LexerNoViableAltException) this.interpreter.consume(this.input);
			else this.input.consume();
		}
	}
	get inputStream() {
		return this.input;
	}
	set inputStream(input) {
		this.reset(false);
		this.input = input;
	}
	set tokenFactory(factory) {
		this.factory = factory;
	}
	get tokenFactory() {
		return this.factory;
	}
	get sourceName() {
		return this.input.getSourceName();
	}
	get line() {
		return this.interpreter.line;
	}
	set line(line) {
		this.interpreter.line = line;
	}
	get column() {
		return this.interpreter.column;
	}
	set column(column) {
		this.interpreter.column = column;
	}
	get text() {
		if (this.#text) return this.#text;
		else return this.interpreter.getText(this.input);
	}
	set text(text) {
		this.#text = text;
	}
};
var DFASerializer = class {
	static {
		__name(this, "DFASerializer");
	}
	dfa;
	vocabulary;
	constructor(dfa, vocabulary) {
		this.dfa = dfa;
		this.vocabulary = vocabulary;
	}
	toString() {
		if (!this.dfa.s0) return "";
		let buf = "";
		const states = this.dfa.getStates();
		for (const s of states) {
			let n2 = 0;
			n2 = s.edges.length;
			for (let i = 0; i < n2; i++) {
				const t = s.edges[i];
				if (t && t.stateNumber !== 0x7fffffff) {
					buf += this.getStateString(s);
					const label = this.getEdgeLabel(i);
					buf += "-";
					buf += label;
					buf += "->";
					buf += this.getStateString(t);
					buf += "\n";
				}
			}
		}
		return buf;
	}
	getEdgeLabel(i) {
		return `${this.vocabulary.getDisplayName(i - 1)}`;
	}
	getStateString(s) {
		const n2 = s.stateNumber;
		const baseStateStr = (s.isAcceptState ? ":" : "") + "s" + n2 + (s.requiresFullContext ? "^" : "");
		if (s.isAcceptState) {
			if (s.predicates !== null) return `${baseStateStr}=>${s.predicates.toString()}`;
			return `${baseStateStr}=>${s.prediction}`;
		} else return `${baseStateStr}`;
	}
};
var LexerDFASerializer = class extends DFASerializer {
	static {
		__name(this, "LexerDFASerializer");
	}
	constructor(dfa) {
		super(dfa, Vocabulary.EMPTY_VOCABULARY);
	}
	getEdgeLabel = /* @__PURE__ */ __name((i) => {
		return "'" + String.fromCharCode(i) + "'";
	}, "getEdgeLabel");
};
var DFA = class {
	static {
		__name(this, "DFA");
	}
	s0;
	decision;
	atnStartState;
	isPrecedenceDfa;
	states = /* @__PURE__ */ new Map();
	constructor(atnStartState, decision) {
		this.atnStartState = atnStartState;
		this.decision = decision ?? 0;
		let precedenceDfa = false;
		if (atnStartState instanceof StarLoopEntryState) {
			if (atnStartState.precedenceRuleDecision) {
				precedenceDfa = true;
				this.s0 = DFAState.fromState(-1);
			}
		}
		this.isPrecedenceDfa = precedenceDfa;
	}
	[Symbol.iterator] = () => {
		return this.states.values()[Symbol.iterator]();
	};
	getPrecedenceStartState = /* @__PURE__ */ __name((precedence) => {
		if (!this.isPrecedenceDfa) throw new Error(`Only precedence DFAs may contain a precedence start state.`);
		if (!this.s0 || !this.s0.edges || precedence < 0 || precedence >= this.s0.edges.length) return;
		return this.s0.edges[precedence];
	}, "getPrecedenceStartState");
	setPrecedenceStartState = /* @__PURE__ */ __name((precedence, startState) => {
		if (!this.isPrecedenceDfa) throw new Error(`Only precedence DFAs may contain a precedence start state.`);
		if (precedence < 0 || !this.s0) return;
		this.s0.edges[precedence] = startState;
	}, "setPrecedenceStartState");
	getStates() {
		const result = [...this.states.values()];
		result.sort((o1, o2) => {
			return o1.stateNumber - o2.stateNumber;
		});
		return result;
	}
	getState(state) {
		return this.states.get(state.configs.hashCode()) ?? null;
	}
	getStateForConfigs(configs) {
		return this.states.get(configs.hashCode()) ?? null;
	}
	addState(state) {
		const hash = state.configs.hashCode();
		if (this.states.has(hash)) return;
		this.states.set(hash, state);
		state.stateNumber = this.states.size - 1;
	}
	toString(vocabulary) {
		if (!vocabulary) return this.toString(Vocabulary.EMPTY_VOCABULARY);
		if (!this.s0) return "";
		return new DFASerializer(this, vocabulary).toString() ?? "";
	}
	toLexerString() {
		if (!this.s0) return "";
		return new LexerDFASerializer(this).toString() ?? "";
	}
	get length() {
		return this.states.size;
	}
};
var LexerIndexedCustomAction = class _LexerIndexedCustomAction {
	static {
		__name(this, "LexerIndexedCustomAction");
	}
	offset;
	action;
	actionType;
	isPositionDependent = true;
	cachedHashCode;
	constructor(offset, action) {
		this.actionType = action.actionType;
		this.offset = offset;
		this.action = action;
	}
	execute(lexer) {
		this.action.execute(lexer);
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hash = MurmurHash.initialize();
			hash = MurmurHash.update(hash, this.offset);
			hash = MurmurHash.updateFromComparable(hash, this.action);
			this.cachedHashCode = MurmurHash.finish(hash, 2);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (!(other instanceof _LexerIndexedCustomAction)) return false;
		return this.offset === other.offset && this.action === other.action;
	}
};
var LexerActionExecutor = class _LexerActionExecutor {
	static {
		__name(this, "LexerActionExecutor");
	}
	lexerActions;
	actionType;
	isPositionDependent = false;
	cachedHashCode;
	constructor(lexerActions) {
		this.actionType = -1;
		this.lexerActions = lexerActions ?? [];
		return this;
	}
	static append(lexerActionExecutor, lexerAction) {
		if (lexerActionExecutor === null) return new _LexerActionExecutor([lexerAction]);
		const lexerActions = lexerActionExecutor.lexerActions.concat([lexerAction]);
		return new _LexerActionExecutor(lexerActions);
	}
	fixOffsetBeforeMatch(offset) {
		let updatedLexerActions = null;
		for (let i = 0; i < this.lexerActions.length; i++) if (this.lexerActions[i].isPositionDependent && !(this.lexerActions[i] instanceof LexerIndexedCustomAction)) {
			if (updatedLexerActions === null) updatedLexerActions = this.lexerActions.concat([]);
			updatedLexerActions[i] = new LexerIndexedCustomAction(offset, this.lexerActions[i]);
		}
		if (updatedLexerActions === null) return this;
		else return new _LexerActionExecutor(updatedLexerActions);
	}
	execute(lexer, input, startIndex) {
		if (input === void 0 || startIndex === void 0) return;
		let requiresSeek = false;
		const stopIndex = input.index;
		try {
			for (const lexerAction of this.lexerActions) {
				let action = lexerAction;
				if (lexerAction instanceof LexerIndexedCustomAction) {
					const offset = lexerAction.offset;
					input.seek(startIndex + offset);
					action = lexerAction.action;
					requiresSeek = startIndex + offset !== stopIndex;
				} else if (lexerAction.isPositionDependent) {
					input.seek(stopIndex);
					requiresSeek = false;
				}
				action.execute(lexer);
			}
		} finally {
			if (requiresSeek) input.seek(stopIndex);
		}
	}
	hashCode() {
		if (this.cachedHashCode === void 0) {
			let hashCode = MurmurHash.initialize(7);
			for (const lexerAction of this.lexerActions) hashCode = MurmurHash.update(hashCode, lexerAction.hashCode());
			this.cachedHashCode = MurmurHash.finish(hashCode, this.lexerActions.length);
		}
		return this.cachedHashCode;
	}
	equals(other) {
		if (this === other) return true;
		if (this.cachedHashCode !== other.cachedHashCode) return false;
		if (this.lexerActions.length !== other.lexerActions.length) return false;
		return this.lexerActions.every((action, index) => {
			return action.equals(other.lexerActions[index]);
		});
	}
};
var OrderedHashSet = class _OrderedHashSet extends HashSet {
	static {
		__name(this, "OrderedHashSet");
	}
	elements = [];
	getOrAdd(o) {
		const oldSize = this.size;
		const result = super.getOrAdd(o);
		if (this.size > oldSize) this.elements.push(o);
		return result;
	}
	equals(o) {
		if (!(o instanceof _OrderedHashSet)) return false;
		return super.equals(o);
	}
	clear() {
		super.clear();
		this.elements = [];
	}
	*[Symbol.iterator]() {
		yield* this.elements;
	}
	toArray() {
		return this.elements.slice(0);
	}
};
var OrderedATNConfigSet = class extends ATNConfigSet {
	static {
		__name(this, "OrderedATNConfigSet");
	}
	constructor() {
		super();
		this.configLookup = new OrderedHashSet();
	}
};
var LexerATNSimulator = class _LexerATNSimulator extends ATNSimulator {
	static {
		__name(this, "LexerATNSimulator");
	}
	static debug = false;
	decisionToDFA;
	recognizer = null;
	startIndex = -1;
	line = 1;
	column = 0;
	mode = Lexer.DEFAULT_MODE;
	prevAccept;
	options;
	lexerATNConfigFactory;
	constructor(recog, atn, decisionToDFA, sharedContextCache) {
		super(atn, sharedContextCache);
		this.decisionToDFA = decisionToDFA;
		this.recognizer = recog;
		if (recog) this.options = recog.options;
		else this.options = {
			minDFAEdge: 0,
			maxDFAEdge: 256,
			minCodePoint: 0,
			maxCodePoint: 1114111
		};
	}
	match(input, mode) {
		this.mode = mode;
		const mark = input.mark();
		try {
			this.startIndex = input.index;
			this.prevAccept = void 0;
			const dfa = this.decisionToDFA[mode];
			if (!dfa.s0) return this.matchATN(input);
			return this.execATN(input, dfa.s0);
		} finally {
			input.release(mark);
		}
	}
	reset() {
		this.prevAccept = void 0;
		this.startIndex = -1;
		this.line = 1;
		this.column = 0;
		this.mode = Lexer.DEFAULT_MODE;
	}
	clearDFA() {
		for (let d = 0; d < this.decisionToDFA.length; d++) this.decisionToDFA[d] = new DFA(this.atn.getDecisionState(d), d);
	}
	getDFA(mode) {
		return this.decisionToDFA[mode];
	}
	getText(input) {
		return input.getTextFromRange(this.startIndex, input.index - 1);
	}
	consume(input) {
		if (input.LA(1) === "\n".charCodeAt(0)) {
			this.line += 1;
			this.column = 0;
		} else this.column += 1;
		input.consume();
	}
	getTokenName(tt) {
		if (tt === Token.EOF) return "EOF";
		else return "'" + String.fromCharCode(tt) + "'";
	}
	matchATN(input) {
		const startState = this.atn.modeToStartState[this.mode];
		if (_LexerATNSimulator.debug) console.log("matchATN mode " + this.mode + " start: " + startState);
		const oldMode = this.mode;
		const s0Closure = this.computeStartState(input, startState);
		const suppressEdge = s0Closure.hasSemanticContext;
		s0Closure.hasSemanticContext = false;
		const next = this.addDFAState(s0Closure);
		if (!suppressEdge) this.decisionToDFA[this.mode].s0 = next;
		const predict = this.execATN(input, next);
		if (_LexerATNSimulator.debug) console.log("DFA after matchATN: " + this.decisionToDFA[oldMode].toLexerString());
		return predict;
	}
	execATN(input, state) {
		if (_LexerATNSimulator.debug) console.log("start state closure=" + state.configs);
		if (state.isAcceptState) this.captureSimState(input, state);
		let t = input.LA(1);
		while (true) {
			if (_LexerATNSimulator.debug) console.log("execATN loop starting closure: " + state.configs);
			let target = this.getExistingTargetState(state, t);
			if (!target) target = this.computeTargetState(input, state, t);
			if (target === ATNSimulator.ERROR) break;
			if (t !== Token.EOF) this.consume(input);
			if (target.isAcceptState) {
				this.captureSimState(input, target);
				if (t === Token.EOF) break;
			}
			t = input.LA(1);
			state = target;
		}
		return this.failOrAccept(input, state.configs, t);
	}
	getExistingTargetState(s, t) {
		if (t >= this.options.minDFAEdge && t <= this.options.maxDFAEdge) {
			const target = s.edges[t - this.options.minDFAEdge];
			if (_LexerATNSimulator.debug && target) console.log("reuse state " + s.stateNumber + " edge to " + target.stateNumber);
			return target;
		}
	}
	computeTargetState(input, s, t) {
		const reach = new OrderedATNConfigSet();
		this.getReachableConfigSet(input, s.configs, reach, t);
		if (reach.length === 0) {
			if (!reach.hasSemanticContext) this.addDFAEdge(s, t, ATNSimulator.ERROR);
			return ATNSimulator.ERROR;
		}
		return this.addDFAEdge(s, t, null, reach);
	}
	failOrAccept(input, reach, t) {
		if (this.prevAccept?.dfaState) {
			const { dfaState, index, line, column } = this.prevAccept;
			this.accept(input, dfaState.lexerActionExecutor, this.startIndex, index, line, column);
			return dfaState.prediction;
		}
		if (t === Token.EOF && input.index === this.startIndex) return Token.EOF;
		throw new LexerNoViableAltException(this.recognizer, input, this.startIndex, reach);
	}
	getReachableConfigSet(input, closure, reach, t) {
		let skipAlt = ATN.INVALID_ALT_NUMBER;
		for (const cfg of closure) {
			const currentAltReachedAcceptState = cfg.alt === skipAlt;
			if (currentAltReachedAcceptState && cfg.passedThroughNonGreedyDecision) continue;
			if (_LexerATNSimulator.debug) console.log("testing %s at %s\n", this.getTokenName(t), cfg.toString(this.recognizer, true));
			for (const trans of cfg.state.transitions) {
				const target = this.getReachableTarget(trans, t);
				if (target) {
					let lexerActionExecutor = cfg.lexerActionExecutor;
					if (lexerActionExecutor) lexerActionExecutor = lexerActionExecutor.fixOffsetBeforeMatch(input.index - this.startIndex);
					const treatEofAsEpsilon = t === Token.EOF;
					const config = LexerATNConfig.createWithExecutor(cfg, target, lexerActionExecutor);
					if (this.closure(input, config, reach, currentAltReachedAcceptState, true, treatEofAsEpsilon)) skipAlt = cfg.alt;
				}
			}
		}
	}
	accept(input, lexerActionExecutor, startIndex, index, line, charPos) {
		if (_LexerATNSimulator.debug) console.log("ACTION %s\n", lexerActionExecutor);
		input.seek(index);
		this.line = line;
		this.column = charPos;
		if (lexerActionExecutor && this.recognizer) lexerActionExecutor.execute(this.recognizer, input, startIndex);
	}
	getReachableTarget(trans, t) {
		if (trans.matches(t, this.options.minCodePoint, this.options.maxCodePoint)) return trans.target;
		else return;
	}
	computeStartState(input, p) {
		const initialContext = EmptyPredictionContext.instance;
		const configs = new OrderedATNConfigSet();
		for (let i = 0; i < p.transitions.length; i++) {
			const target = p.transitions[i].target;
			const cfg = LexerATNConfig.createWithContext(target, i + 1, initialContext);
			this.closure(input, cfg, configs, false, false, false);
		}
		return configs;
	}
	closure(input, config, configs, currentAltReachedAcceptState, speculative, treatEofAsEpsilon) {
		let cfg = null;
		if (_LexerATNSimulator.debug) console.log("closure(" + config.toString(this.recognizer, true) + ")");
		if (config.state.constructor.stateType === ATNState.RULE_STOP) {
			if (_LexerATNSimulator.debug) {
				if (this.recognizer !== null) console.log("closure at %s rule stop %s\n", this.recognizer.ruleNames[config.state.ruleIndex], config);
				else console.log("closure at rule stop %s\n", config);
			}
			if (!config.context || config.context.hasEmptyPath()) {
				if (!config.context || config.context.isEmpty()) {
					configs.add(config);
					return true;
				} else {
					configs.add(LexerATNConfig.createWithConfig(config.state, config, EmptyPredictionContext.instance));
					currentAltReachedAcceptState = true;
				}
			}
			if (config.context && !config.context.isEmpty()) {
				for (let i = 0; i < config.context.length; i++) if (config.context.getReturnState(i) !== PredictionContext.EMPTY_RETURN_STATE) {
					const newContext = config.context.getParent(i);
					const returnState = this.atn.states[config.context.getReturnState(i)];
					cfg = LexerATNConfig.createWithConfig(returnState, config, newContext);
					currentAltReachedAcceptState = this.closure(input, cfg, configs, currentAltReachedAcceptState, speculative, treatEofAsEpsilon);
				}
			}
			return currentAltReachedAcceptState;
		}
		if (!config.state.epsilonOnlyTransitions) {
			if (!currentAltReachedAcceptState || !config.passedThroughNonGreedyDecision) configs.add(config);
		}
		for (const trans of config.state.transitions) {
			cfg = this.getEpsilonTarget(input, config, trans, configs, speculative, treatEofAsEpsilon);
			if (cfg) currentAltReachedAcceptState = this.closure(input, cfg, configs, currentAltReachedAcceptState, speculative, treatEofAsEpsilon);
		}
		return currentAltReachedAcceptState;
	}
	getEpsilonTarget(input, config, trans, configs, speculative, treatEofAsEpsilon) {
		if (!this.lexerATNConfigFactory) this.setupATNFactoryLookup();
		const factory = this.lexerATNConfigFactory[trans.transitionType];
		if (!factory) return null;
		return factory(input, config, trans, configs, speculative, treatEofAsEpsilon);
	}
	setupATNFactoryLookup() {
		this.lexerATNConfigFactory = [];
		this.lexerATNConfigFactory[Transition.RULE] = (input, config, trans) => {
			const newContext = createSingletonPredictionContext(config.context ?? void 0, trans.followState.stateNumber);
			return LexerATNConfig.createWithConfig(trans.target, config, newContext);
		};
		this.lexerATNConfigFactory[Transition.PRECEDENCE] = () => {
			throw new Error("Precedence predicates are not supported in lexers.");
		};
		this.lexerATNConfigFactory[Transition.PREDICATE] = (input, config, trans, configs, speculative) => {
			const pt = trans;
			if (_LexerATNSimulator.debug) console.log("EVAL rule " + pt.ruleIndex + ":" + pt.predIndex);
			configs.hasSemanticContext = true;
			if (this.evaluatePredicate(input, pt.ruleIndex, pt.predIndex, speculative)) return LexerATNConfig.createWithConfig(trans.target, config);
			return null;
		};
		this.lexerATNConfigFactory[Transition.ACTION] = (input, config, trans) => {
			if (config.context === null || config.context.hasEmptyPath()) {
				const lexerActionExecutor = LexerActionExecutor.append(config.lexerActionExecutor, this.atn.lexerActions[trans.actionIndex]);
				return LexerATNConfig.createWithExecutor(config, trans.target, lexerActionExecutor);
			} else return LexerATNConfig.createWithConfig(trans.target, config);
		};
		this.lexerATNConfigFactory[Transition.EPSILON] = (input, config, trans) => {
			return LexerATNConfig.createWithConfig(trans.target, config);
		};
		const simple = /* @__PURE__ */ __name((input, config, trans, configs, speculative, treatEofAsEpsilon) => {
			if (treatEofAsEpsilon) {
				if (trans.matches(Token.EOF, this.options.minCodePoint, this.options.maxCodePoint)) return LexerATNConfig.createWithConfig(trans.target, config);
			}
			return null;
		}, "simple");
		this.lexerATNConfigFactory[Transition.ATOM] = simple;
		this.lexerATNConfigFactory[Transition.RANGE] = simple;
		this.lexerATNConfigFactory[Transition.SET] = simple;
	}
	evaluatePredicate(input, ruleIndex, predIndex, speculative) {
		if (!this.recognizer) return true;
		if (!speculative) return this.recognizer.sempred(null, ruleIndex, predIndex);
		const savedColumn = this.column;
		const savedLine = this.line;
		const index = input.index;
		const marker = input.mark();
		try {
			this.consume(input);
			return this.recognizer.sempred(null, ruleIndex, predIndex);
		} finally {
			this.column = savedColumn;
			this.line = savedLine;
			input.seek(index);
			input.release(marker);
		}
	}
	captureSimState(input, dfaState) {
		this.prevAccept = {
			index: input.index,
			line: this.line,
			column: this.column,
			dfaState
		};
	}
	addDFAEdge(from, tk, to, configs) {
		if (!to && configs) {
			const suppressEdge = configs.hasSemanticContext;
			configs.hasSemanticContext = false;
			to = this.addDFAState(configs);
			if (suppressEdge) return to;
		}
		if (tk < this.options.minDFAEdge || tk > this.options.maxDFAEdge) return to;
		if (_LexerATNSimulator.debug) console.log("EDGE " + from + " -> " + to + " upon " + tk);
		from.edges[tk - this.options.minDFAEdge] = to;
		return to;
	}
	addDFAState(configs) {
		const dfa = this.decisionToDFA[this.mode];
		const existing = dfa.getStateForConfigs(configs);
		if (existing) return existing;
		const proposed = DFAState.fromConfigs(configs);
		const firstConfigWithRuleStopState = configs.firstStopState;
		if (firstConfigWithRuleStopState) {
			proposed.isAcceptState = true;
			proposed.lexerActionExecutor = firstConfigWithRuleStopState.lexerActionExecutor;
			proposed.prediction = this.atn.ruleToTokenType[firstConfigWithRuleStopState.state.ruleIndex];
		}
		configs.setReadonly(true);
		dfa.addState(proposed);
		return proposed;
	}
};
var ParseInfo = class {
	static {
		__name(this, "ParseInfo");
	}
	atnSimulator;
	constructor(atnSimulator) {
		this.atnSimulator = atnSimulator;
	}
	getDecisionInfo() {
		return this.atnSimulator.getDecisionInfo();
	}
	getLLDecisions() {
		const decisions = this.atnSimulator.getDecisionInfo();
		const result = new Array();
		for (let i = 0; i < decisions.length; i++) if (decisions[i].llFallback > 0) result.push(i);
		return result;
	}
	getTotalTimeInPrediction() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let t = 0;
		for (const decision of decisions) t += decision.timeInPrediction;
		return t;
	}
	getTotalSLLLookaheadOps() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let k = 0;
		for (const decision of decisions) k += decision.sllTotalLook;
		return k;
	}
	getTotalLLLookaheadOps() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let k = 0;
		for (const decision of decisions) k += decision.llTotalLook;
		return k;
	}
	getTotalSLLATNLookaheadOps() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let k = 0;
		for (const decision of decisions) k += decision.sllATNTransitions;
		return k;
	}
	getTotalLLATNLookaheadOps() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let k = 0;
		for (const decision of decisions) k += decision.llATNTransitions;
		return k;
	}
	getTotalATNLookaheadOps() {
		const decisions = this.atnSimulator.getDecisionInfo();
		let k = 0;
		for (const decision of decisions) {
			k += decision.sllATNTransitions;
			k += decision.llATNTransitions;
		}
		return k;
	}
	getDFASize(decision) {
		if (decision === void 0) {
			let n2 = 0;
			const decisionToDFA = this.atnSimulator.decisionToDFA;
			for (let i = 0; i < decisionToDFA.length; i++) n2 += this.getDFASize(i);
			return n2;
		} else return this.atnSimulator.decisionToDFA[decision].length;
	}
};
var NoViableAltException = class extends RecognitionException {
	static {
		__name(this, "NoViableAltException");
	}
	deadEndConfigs = null;
	startToken;
	constructor(recognizer, input = null, startToken = null, offendingToken = null, deadEndConfigs = null, ctx = null) {
		ctx = ctx ?? recognizer.context;
		offendingToken = offendingToken ?? recognizer.getCurrentToken();
		startToken = startToken ?? recognizer.getCurrentToken();
		input = input ?? recognizer.inputStream;
		super({
			message: "",
			recognizer,
			input,
			ctx
		});
		this.deadEndConfigs = deadEndConfigs;
		this.startToken = startToken;
		this.offendingToken = offendingToken;
	}
};
var DoubleDict = class {
	static {
		__name(this, "DoubleDict");
	}
	cacheMap;
	constructor() {
		this.cacheMap = new HashMap();
	}
	get(a, b) {
		const d = this.cacheMap.get(a) ?? null;
		return d === null ? null : d.get(b) ?? null;
	}
	set(a, b, o) {
		let d = this.cacheMap.get(a);
		if (!d) {
			d = new HashMap();
			this.cacheMap.set(a, d);
		}
		d.set(b, o);
	}
};
var SubsetEqualityComparer = class _SubsetEqualityComparer {
	static {
		__name(this, "SubsetEqualityComparer");
	}
	static instance = new _SubsetEqualityComparer();
	hashCode(config) {
		let hashCode = MurmurHash.initialize(7);
		hashCode = MurmurHash.update(hashCode, config.state.stateNumber);
		hashCode = MurmurHash.updateFromComparable(hashCode, config.context);
		hashCode = MurmurHash.finish(hashCode, 2);
		return hashCode;
	}
	equals(a, b) {
		return a.state.stateNumber === b.state.stateNumber && (a.context?.equals(b.context) ?? true);
	}
};
var PredictionMode = class _PredictionMode {
	static {
		__name(this, "PredictionMode");
	}
	static SLL = 0;
	static LL = 1;
	static LL_EXACT_AMBIG_DETECTION = 2;
	static hasSLLConflictTerminatingPrediction(mode, configs) {
		if (_PredictionMode.allConfigsInRuleStopStates(configs)) return true;
		if (mode === _PredictionMode.SLL) {
			if (configs.hasSemanticContext) {
				const dup = new ATNConfigSet();
				for (let c of configs) {
					c = ATNConfig.duplicate(c, SemanticContext.NONE);
					dup.add(c);
				}
				configs = dup;
			}
		}
		const altSets = _PredictionMode.getConflictingAltSubsets(configs);
		return _PredictionMode.hasConflictingAltSet(altSets) && !_PredictionMode.hasStateAssociatedWithOneAlt(configs);
	}
	static hasConfigInRuleStopState(configs) {
		for (const c of configs) if (c.state instanceof RuleStopState) return true;
		return false;
	}
	static allConfigsInRuleStopStates(configs) {
		for (const c of configs) if (!(c.state instanceof RuleStopState)) return false;
		return true;
	}
	static resolvesToJustOneViableAlt(altSets) {
		return _PredictionMode.getSingleViableAlt(altSets);
	}
	static allSubsetsConflict(altSets) {
		return !_PredictionMode.hasNonConflictingAltSet(altSets);
	}
	static hasNonConflictingAltSet(altSets) {
		for (const alts of altSets) if (alts.length === 1) return true;
		return false;
	}
	static hasConflictingAltSet(altSets) {
		for (const alts of altSets) if (alts.length > 1) return true;
		return false;
	}
	static allSubsetsEqual(altSets) {
		let first = null;
		for (const alts of altSets) if (first === null) first = alts;
		else if (alts !== first) return false;
		return true;
	}
	static getUniqueAlt(altSets) {
		const all = _PredictionMode.getAlts(altSets);
		if (all.length === 1) return all.nextSetBit(0);
		else return ATN.INVALID_ALT_NUMBER;
	}
	static getAlts(altSets) {
		const all = new BitSet();
		altSets.forEach((alts) => {
			all.or(alts);
		});
		return all;
	}
	static getConflictingAltSubsets(configs) {
		const configToAlts = new HashMap(SubsetEqualityComparer.instance);
		for (const cfg of configs) {
			let alts = configToAlts.get(cfg);
			if (!alts) {
				alts = new BitSet();
				configToAlts.set(cfg, alts);
			}
			alts.set(cfg.alt);
		}
		return Array.from(configToAlts.values());
	}
	static getStateToAltMap(configs) {
		const m2 = new HashMap(ObjectEqualityComparator.instance);
		for (const c of configs) {
			let alts = m2.get(c.state);
			if (!alts) {
				alts = new BitSet();
				m2.set(c.state, alts);
			}
			alts.set(c.alt);
		}
		return m2;
	}
	static hasStateAssociatedWithOneAlt(configs) {
		const counts = {};
		for (const c of configs) {
			const stateNumber = c.state.stateNumber;
			if (!counts[stateNumber]) counts[stateNumber] = 0;
			counts[stateNumber]++;
		}
		return Object.values(counts).some((count) => {
			return count === 1;
		});
	}
	static getSingleViableAlt(altSets) {
		let result = null;
		for (const alts of altSets) {
			const minAlt = alts.nextSetBit(0);
			if (result === null) result = minAlt;
			else if (result !== minAlt) return ATN.INVALID_ALT_NUMBER;
		}
		return result ?? 0;
	}
};
var ParserATNSimulator = class _ParserATNSimulator extends ATNSimulator {
	static {
		__name(this, "ParserATNSimulator");
	}
	static traceATNSimulator = false;
	static debug;
	static debugAdd = false;
	static debugClosure = false;
	static dfaDebug = false;
	static retryDebug = false;
	predictionMode;
	decisionToDFA;
	parser;
	mergeCache = new DoubleDict();
	predictionState;
	constructor(recog, atn, decisionToDFA, sharedContextCache) {
		super(atn, sharedContextCache);
		this.parser = recog;
		this.decisionToDFA = decisionToDFA;
	}
	static getUniqueAlt(configs) {
		let alt = ATN.INVALID_ALT_NUMBER;
		for (const c of configs) if (alt === ATN.INVALID_ALT_NUMBER) alt = c.alt;
		else if (c.alt !== alt) return ATN.INVALID_ALT_NUMBER;
		return alt;
	}
	reset() {}
	clearDFA() {
		for (let d = 0; d < this.decisionToDFA.length; d++) this.decisionToDFA[d] = new DFA(this.atn.getDecisionState(d), d);
	}
	adaptivePredict(input, decision, outerContext) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.traceATNSimulator) console.log("adaptivePredict decision " + decision + " exec LA(1)==" + this.getLookaheadName(input) + " line " + input.LT(1).line + ":" + input.LT(1).column);
		const dfa = this.decisionToDFA[decision];
		this.predictionState = {
			input,
			startIndex: input.index,
			outerContext: outerContext ?? void 0,
			dfa
		};
		const m2 = input.mark();
		const index = input.index;
		try {
			let s0;
			if (dfa.isPrecedenceDfa) s0 = dfa.getPrecedenceStartState(this.parser.getPrecedence());
			else s0 = dfa.s0;
			if (!s0) {
				if (!outerContext) outerContext = ParserRuleContext.empty;
				if (_ParserATNSimulator.debug) console.log("predictATN decision " + dfa.decision + " exec LA(1)==" + this.getLookaheadName(input) + ", outerContext=" + outerContext.toString(this.parser.ruleNames));
				let s0_closure = this.computeStartState(dfa.atnStartState, ParserRuleContext.empty, false);
				if (dfa.isPrecedenceDfa) {
					s0_closure = this.applyPrecedenceFilter(s0_closure);
					s0 = this.addDFAState(dfa, DFAState.fromConfigs(s0_closure));
					dfa.setPrecedenceStartState(this.parser.getPrecedence(), s0);
				} else {
					s0 = this.addDFAState(dfa, DFAState.fromConfigs(s0_closure));
					dfa.s0 = s0;
				}
			}
			const alt = this.execATN(dfa, s0, input, index, outerContext);
			if (_ParserATNSimulator.debug) console.log("DFA after predictATN: " + dfa.toString(this.parser.vocabulary));
			return alt;
		} finally {
			this.predictionState.dfa = void 0;
			this.mergeCache = new DoubleDict();
			input.seek(index);
			input.release(m2);
		}
	}
	execATN(dfa, s0, input, startIndex, outerContext) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.traceATNSimulator) console.log("execATN decision " + dfa.decision + ", DFA state " + s0 + ", LA(1)==" + this.getLookaheadName(input) + " line " + input.LT(1).line + ":" + input.LT(1).column);
		let alt;
		let previousState = s0;
		let t = input.LA(1);
		while (true) {
			let nextState = this.getExistingTargetState(previousState, t);
			if (!nextState) nextState = this.computeTargetState(dfa, previousState, t);
			if (nextState === ATNSimulator.ERROR) {
				const e = this.noViableAlt(input, outerContext, previousState.configs, startIndex);
				input.seek(startIndex);
				alt = this.getSynValidOrSemInvalidAltThatFinishedDecisionEntryRule(previousState.configs, outerContext);
				if (alt !== ATN.INVALID_ALT_NUMBER) return alt;
				else throw e;
			}
			if (nextState.requiresFullContext && this.predictionMode !== PredictionMode.SLL) {
				let conflictingAlts = null;
				if (nextState.predicates !== null) {
					if (_ParserATNSimulator.debug) console.log("DFA state has preds in DFA sim LL failover");
					const conflictIndex = input.index;
					if (conflictIndex !== startIndex) input.seek(startIndex);
					conflictingAlts = this.evalSemanticContext(nextState.predicates, outerContext, true);
					if (conflictingAlts.length === 1) {
						if (_ParserATNSimulator.debug) console.log("Full LL avoided");
						return conflictingAlts.nextSetBit(0);
					}
					if (conflictIndex !== startIndex) input.seek(conflictIndex);
				}
				if (_ParserATNSimulator.dfaDebug) console.log("ctx sensitive state " + outerContext + " in " + nextState);
				const s0_closure = this.computeStartState(dfa.atnStartState, outerContext, true);
				this.reportAttemptingFullContext(dfa, conflictingAlts, nextState.configs, startIndex, input.index);
				alt = this.execATNWithFullContext(dfa, nextState, s0_closure, input, startIndex, outerContext);
				return alt;
			}
			if (nextState.isAcceptState) {
				if (nextState.predicates === null) return nextState.prediction;
				const stopIndex = input.index;
				input.seek(startIndex);
				const alts = this.evalSemanticContext(nextState.predicates, outerContext, true);
				if (alts.length === 0) throw this.noViableAlt(input, outerContext, nextState.configs, startIndex);
				if (alts.length === 1) return alts.nextSetBit(0);
				this.reportAmbiguity(dfa, nextState, startIndex, stopIndex, false, alts, nextState.configs);
				return alts.nextSetBit(0);
			}
			previousState = nextState;
			if (t !== Token.EOF) {
				input.consume();
				t = input.LA(1);
			}
		}
	}
	getExistingTargetState(previousD, t) {
		return previousD.edges[t + 1];
	}
	computeTargetState(dfa, previousD, t) {
		const reach = this.computeReachSet(previousD.configs, t, false);
		if (reach === null) {
			this.addDFAEdge(dfa, previousD, t, ATNSimulator.ERROR);
			return ATNSimulator.ERROR;
		}
		let D = DFAState.fromConfigs(reach);
		const predictedAlt = _ParserATNSimulator.getUniqueAlt(reach);
		if (_ParserATNSimulator.debug) {
			const altSubSets = PredictionMode.getConflictingAltSubsets(reach);
			console.log("SLL altSubSets=" + arrayToString(altSubSets) + ", configs=" + reach + ", predict=" + predictedAlt + ", allSubsetsConflict=" + PredictionMode.allSubsetsConflict(altSubSets) + ", conflictingAlts=" + this.getConflictingAlts(reach));
		}
		if (predictedAlt !== ATN.INVALID_ALT_NUMBER) {
			D.isAcceptState = true;
			D.configs.uniqueAlt = predictedAlt;
			D.prediction = predictedAlt;
		} else if (PredictionMode.hasSLLConflictTerminatingPrediction(this.predictionMode, reach)) {
			D.configs.conflictingAlts = this.getConflictingAlts(reach);
			D.requiresFullContext = true;
			D.isAcceptState = true;
			D.prediction = D.configs.conflictingAlts.nextSetBit(0);
		}
		if (D.isAcceptState && D.configs.hasSemanticContext) {
			this.predicateDFAState(D, this.atn.getDecisionState(dfa.decision));
			if (D.predicates !== null) D.prediction = ATN.INVALID_ALT_NUMBER;
		}
		D = this.addDFAEdge(dfa, previousD, t, D);
		return D;
	}
	getRuleName(index) {
		if (this.parser !== null && index >= 0) return this.parser.ruleNames[index];
		else return "<rule " + index + ">";
	}
	getTokenName(t) {
		if (t === Token.EOF) return "EOF";
		const displayName = (this.parser?.vocabulary ?? Vocabulary.EMPTY_VOCABULARY).getDisplayName(t);
		if (displayName === t.toString()) return displayName;
		return displayName + "<" + t + ">";
	}
	getLookaheadName(input) {
		return this.getTokenName(input.LA(1));
	}
	dumpDeadEndConfigs(e) {
		console.log("dead end configs: ");
		const decs = e.deadEndConfigs;
		for (const c of decs) {
			let trans = "no edges";
			if (c.state.transitions.length > 0) {
				const t = c.state.transitions[0];
				if (t instanceof AtomTransition) trans = "Atom " + this.getTokenName(t.labelValue);
				else if (t instanceof SetTransition) trans = (t instanceof NotSetTransition ? "~" : "") + "Set " + t.label;
			}
			console.error(c.toString(this.parser, true) + ":" + trans);
		}
	}
	predicateDFAState(dfaState, decisionState) {
		const altCount = decisionState.transitions.length;
		const altsToCollectPredsFrom = this.getConflictingAltsOrUniqueAlt(dfaState.configs);
		const altToPred = this.getPredsForAmbigAlts(altsToCollectPredsFrom, dfaState.configs, altCount);
		if (altToPred !== null) {
			dfaState.predicates = this.getPredicatePredictions(altsToCollectPredsFrom, altToPred);
			dfaState.prediction = ATN.INVALID_ALT_NUMBER;
		} else dfaState.prediction = altsToCollectPredsFrom.nextSetBit(0);
	}
	execATNWithFullContext(dfa, D, s0, input, startIndex, outerContext) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.traceATNSimulator) console.log("execATNWithFullContext " + s0);
		const fullCtx = true;
		let foundExactAmbig = false;
		let reach;
		let previous = s0;
		input.seek(startIndex);
		let t = input.LA(1);
		let predictedAlt = -1;
		for (;;) {
			reach = this.computeReachSet(previous, t, fullCtx);
			if (reach === null) {
				const e = this.noViableAlt(input, outerContext, previous, startIndex);
				input.seek(startIndex);
				const alt = this.getSynValidOrSemInvalidAltThatFinishedDecisionEntryRule(previous, outerContext);
				if (alt !== ATN.INVALID_ALT_NUMBER) return alt;
				else throw e;
			}
			const altSubSets = PredictionMode.getConflictingAltSubsets(reach);
			if (_ParserATNSimulator.debug) console.log("LL altSubSets=" + altSubSets + ", predict=" + PredictionMode.getUniqueAlt(altSubSets) + ", resolvesToJustOneViableAlt=" + PredictionMode.resolvesToJustOneViableAlt(altSubSets));
			reach.uniqueAlt = _ParserATNSimulator.getUniqueAlt(reach);
			if (reach.uniqueAlt !== ATN.INVALID_ALT_NUMBER) {
				predictedAlt = reach.uniqueAlt;
				break;
			} else if (this.predictionMode !== PredictionMode.LL_EXACT_AMBIG_DETECTION) {
				predictedAlt = PredictionMode.resolvesToJustOneViableAlt(altSubSets);
				if (predictedAlt !== ATN.INVALID_ALT_NUMBER) break;
			} else if (PredictionMode.allSubsetsConflict(altSubSets) && PredictionMode.allSubsetsEqual(altSubSets)) {
				foundExactAmbig = true;
				predictedAlt = PredictionMode.getSingleViableAlt(altSubSets);
				break;
			}
			previous = reach;
			if (t !== Token.EOF) {
				input.consume();
				t = input.LA(1);
			}
		}
		if (reach.uniqueAlt !== ATN.INVALID_ALT_NUMBER) {
			this.reportContextSensitivity(dfa, predictedAlt, reach, startIndex, input.index);
			return predictedAlt;
		}
		this.reportAmbiguity(dfa, D, startIndex, input.index, foundExactAmbig, reach.getAlts(), reach);
		return predictedAlt;
	}
	computeReachSet(closure, t, fullCtx) {
		if (_ParserATNSimulator.debug) console.log("in computeReachSet, starting closure: " + closure);
		const intermediate = new ATNConfigSet(fullCtx);
		let skippedStopStates = null;
		for (const c of closure) {
			if (_ParserATNSimulator.debug) console.log("testing " + this.getTokenName(t) + " at " + c);
			if (c.state instanceof RuleStopState) {
				if (fullCtx || t === Token.EOF) {
					if (skippedStopStates === null) skippedStopStates = [];
					skippedStopStates.push(c);
				}
				continue;
			}
			for (const trans of c.state.transitions) {
				const target = this.getReachableTarget(trans, t);
				if (target !== null) {
					const cfg = ATNConfig.createWithConfig(target, c);
					intermediate.add(cfg, this.mergeCache);
					if (_ParserATNSimulator.debugAdd) console.log("added " + cfg + " to intermediate");
				}
			}
		}
		let reach = null;
		if (skippedStopStates === null && t !== Token.EOF) {
			if (intermediate.length === 1) reach = intermediate;
			else if (_ParserATNSimulator.getUniqueAlt(intermediate) !== ATN.INVALID_ALT_NUMBER) reach = intermediate;
		}
		if (reach === null) {
			reach = new ATNConfigSet(fullCtx);
			const closureBusy = new HashSet();
			const treatEofAsEpsilon = t === Token.EOF;
			for (const config of intermediate) this.closure(config, reach, closureBusy, false, fullCtx, treatEofAsEpsilon);
		}
		if (t === Token.EOF) reach = this.removeAllConfigsNotInRuleStopState(reach, reach === intermediate);
		if (skippedStopStates !== null && (!fullCtx || !PredictionMode.hasConfigInRuleStopState(reach))) for (const config of skippedStopStates) reach.add(config, this.mergeCache);
		if (_ParserATNSimulator.traceATNSimulator) console.log("computeReachSet " + closure + " -> " + reach);
		if (reach.length === 0) return null;
		else return reach;
	}
	removeAllConfigsNotInRuleStopState(configs, lookToEndOfRule) {
		if (PredictionMode.allConfigsInRuleStopStates(configs)) return configs;
		const result = new ATNConfigSet(configs.fullCtx);
		for (const config of configs) {
			if (config.state instanceof RuleStopState) {
				result.add(config, this.mergeCache);
				continue;
			}
			if (lookToEndOfRule && config.state.epsilonOnlyTransitions) {
				if (this.atn.nextTokens(config.state).contains(Token.EPSILON)) {
					const endOfRuleState = this.atn.ruleToStopState[config.state.ruleIndex];
					result.add(ATNConfig.createWithConfig(endOfRuleState, config), this.mergeCache);
				}
			}
		}
		return result;
	}
	computeStartState(p, ctx, fullCtx) {
		const initialContext = predictionContextFromRuleContext(this.atn, ctx);
		const configs = new ATNConfigSet(fullCtx);
		if (_ParserATNSimulator.traceATNSimulator) console.log("computeStartState from ATN state " + p + " initialContext=" + initialContext.toString(this.parser));
		for (let i = 0; i < p.transitions.length; i++) {
			const target = p.transitions[i].target;
			const c = ATNConfig.createWithContext(target, i + 1, initialContext);
			const closureBusy = new HashSet();
			this.closure(c, configs, closureBusy, true, fullCtx, false);
		}
		return configs;
	}
	applyPrecedenceFilter(configs) {
		const statesFromAlt1 = [];
		const configSet = new ATNConfigSet(configs.fullCtx);
		for (const config of configs) {
			if (config.alt !== 1) continue;
			const updatedContext = config.semanticContext.evalPrecedence(this.parser, this.predictionState.outerContext);
			if (updatedContext === null) continue;
			statesFromAlt1[config.state.stateNumber] = config.context;
			if (updatedContext !== config.semanticContext) configSet.add(ATNConfig.duplicate(config, updatedContext), this.mergeCache);
			else configSet.add(config, this.mergeCache);
		}
		for (const config of configs) {
			if (config.alt === 1) continue;
			if (!config.precedenceFilterSuppressed) {
				const context = statesFromAlt1[config.state.stateNumber] || null;
				if (context !== null && context.equals(config.context)) continue;
			}
			configSet.add(config, this.mergeCache);
		}
		return configSet;
	}
	getReachableTarget(trans, ttype) {
		if (trans.matches(ttype, 0, this.atn.maxTokenType)) return trans.target;
		else return null;
	}
	getPredsForAmbigAlts(ambigAlts, configs, altCount) {
		let altToPred = [];
		for (const c of configs) if (ambigAlts.get(c.alt)) altToPred[c.alt] = SemanticContext.orContext(altToPred[c.alt] ?? null, c.semanticContext);
		let nPredAlts = 0;
		for (let i = 1; i < altCount + 1; i++) {
			const pred = altToPred[i] ?? null;
			if (pred === null) altToPred[i] = SemanticContext.NONE;
			else if (pred !== SemanticContext.NONE) nPredAlts += 1;
		}
		if (nPredAlts === 0) altToPred = null;
		if (_ParserATNSimulator.debug) console.log("getPredsForAmbigAlts result " + arrayToString(altToPred));
		return altToPred;
	}
	getPredicatePredictions(ambigAlts, altToPred) {
		const pairs = [];
		let containsPredicate = false;
		for (let i = 1; i < altToPred.length; i++) {
			const pred = altToPred[i];
			if (ambigAlts.get(i)) pairs.push({
				pred,
				alt: i
			});
			if (pred !== SemanticContext.NONE) containsPredicate = true;
		}
		if (!containsPredicate) return null;
		return pairs;
	}
	getSynValidOrSemInvalidAltThatFinishedDecisionEntryRule(configs, outerContext) {
		const splitConfigs = this.splitAccordingToSemanticValidity(configs, outerContext);
		const semValidConfigs = splitConfigs[0];
		const semInvalidConfigs = splitConfigs[1];
		let alt = this.getAltThatFinishedDecisionEntryRule(semValidConfigs);
		if (alt !== ATN.INVALID_ALT_NUMBER) return alt;
		if (semInvalidConfigs.length > 0) {
			alt = this.getAltThatFinishedDecisionEntryRule(semInvalidConfigs);
			if (alt !== ATN.INVALID_ALT_NUMBER) return alt;
		}
		return ATN.INVALID_ALT_NUMBER;
	}
	getAltThatFinishedDecisionEntryRule(configs) {
		const alts = [];
		for (const c of configs) if (c.reachesIntoOuterContext || c.state instanceof RuleStopState && c.context.hasEmptyPath()) {
			if (alts.indexOf(c.alt) < 0) alts.push(c.alt);
		}
		if (alts.length === 0) return ATN.INVALID_ALT_NUMBER;
		else return Math.min(...alts);
	}
	splitAccordingToSemanticValidity(configs, outerContext) {
		const succeeded = new ATNConfigSet(configs.fullCtx);
		const failed = new ATNConfigSet(configs.fullCtx);
		for (const c of configs) if (c.semanticContext !== SemanticContext.NONE) {
			if (c.semanticContext.evaluate(this.parser, outerContext)) succeeded.add(c);
			else failed.add(c);
		} else succeeded.add(c);
		return [succeeded, failed];
	}
	evalSemanticContext(predPredictions, outerContext, complete) {
		const predictions = new BitSet();
		for (const pair of predPredictions) {
			if (pair.pred === SemanticContext.NONE) {
				predictions.set(pair.alt);
				if (!complete) break;
				continue;
			}
			const predicateEvaluationResult = pair.pred.evaluate(this.parser, outerContext);
			if (_ParserATNSimulator.debug || _ParserATNSimulator.dfaDebug) console.log("eval pred " + pair + "=" + predicateEvaluationResult);
			if (predicateEvaluationResult) {
				predictions.set(pair.alt);
				if (!complete) break;
			}
		}
		return predictions;
	}
	closure(config, configs, closureBusy, collectPredicates, fullCtx, treatEofAsEpsilon) {
		this.closureCheckingStopState(config, configs, closureBusy, collectPredicates, fullCtx, 0, treatEofAsEpsilon);
	}
	closureCheckingStopState(config, configs, closureBusy, collectPredicates, fullCtx, depth, treatEofAsEpsilon) {
		if (_ParserATNSimulator.traceATNSimulator || _ParserATNSimulator.debugClosure) console.log("closure(" + config.toString(this.parser, true) + ")");
		if (config.state instanceof RuleStopState) {
			if (config.context && !config.context.isEmpty()) {
				for (let i = 0; i < config.context.length; i++) {
					if (config.context.getReturnState(i) === PredictionContext.EMPTY_RETURN_STATE) {
						if (fullCtx) {
							configs.add(ATNConfig.createWithConfig(config.state, config, EmptyPredictionContext.instance), this.mergeCache);
							continue;
						} else {
							if (_ParserATNSimulator.debug) console.log("FALLING off rule " + this.getRuleName(config.state.ruleIndex));
							this.closure_(config, configs, closureBusy, collectPredicates, fullCtx, depth, treatEofAsEpsilon);
						}
						continue;
					}
					const returnState = this.atn.states[config.context.getReturnState(i)];
					const newContext = config.context.getParent(i);
					const c = ATNConfig.createWithContext(returnState, config.alt, newContext, config.semanticContext);
					c.reachesIntoOuterContext = config.reachesIntoOuterContext;
					this.closureCheckingStopState(c, configs, closureBusy, collectPredicates, fullCtx, depth - 1, treatEofAsEpsilon);
				}
				return;
			} else if (fullCtx) {
				configs.add(config, this.mergeCache);
				return;
			} else if (_ParserATNSimulator.debug) console.log("FALLING off rule " + this.getRuleName(config.state.ruleIndex));
		}
		this.closure_(config, configs, closureBusy, collectPredicates, fullCtx, depth, treatEofAsEpsilon);
	}
	closure_(config, configs, closureBusy, collectPredicates, fullCtx, depth, treatEofAsEpsilon) {
		const p = config.state;
		if (!p.epsilonOnlyTransitions) configs.add(config, this.mergeCache);
		for (let i = 0; i < p.transitions.length; i++) {
			if (i === 0 && this.canDropLoopEntryEdgeInLeftRecursiveRule(config)) continue;
			const t = p.transitions[i];
			const continueCollecting = collectPredicates && !(t instanceof ActionTransition);
			const c = this.getEpsilonTarget(config, t, continueCollecting, depth === 0, fullCtx, treatEofAsEpsilon);
			if (c) {
				let newDepth = depth;
				if (config.state.constructor.stateType === ATNState.RULE_STOP) {
					if (this.predictionState.dfa && this.predictionState?.dfa.isPrecedenceDfa) {
						if (t.outermostPrecedenceReturn === this.predictionState?.dfa.atnStartState?.ruleIndex) c.precedenceFilterSuppressed = true;
					}
					c.reachesIntoOuterContext = true;
					if (closureBusy.getOrAdd(c) !== c) continue;
					configs.dipsIntoOuterContext = true;
					newDepth -= 1;
					if (_ParserATNSimulator.debug) console.log("dips into outer ctx: " + c);
				} else {
					if (!t.isEpsilon && closureBusy.getOrAdd(c) !== c) continue;
					if (t instanceof RuleTransition) {
						if (newDepth >= 0) newDepth += 1;
					}
				}
				this.closureCheckingStopState(c, configs, closureBusy, continueCollecting, fullCtx, newDepth, treatEofAsEpsilon);
			}
		}
	}
	canDropLoopEntryEdgeInLeftRecursiveRule(config) {
		const p = config.state;
		if (p.constructor.stateType !== ATNState.STAR_LOOP_ENTRY || !config.context) return false;
		if (!p.precedenceRuleDecision || config.context.isEmpty() || config.context.hasEmptyPath()) return false;
		const numCtxs = config.context.length;
		for (let i = 0; i < numCtxs; i++) if (this.atn.states[config.context.getReturnState(i)].ruleIndex !== p.ruleIndex) return false;
		const blockEndStateNum = p.transitions[0].target.endState.stateNumber;
		const blockEndState = this.atn.states[blockEndStateNum];
		for (let i = 0; i < numCtxs; i++) {
			const returnStateNumber = config.context.getReturnState(i);
			const returnState = this.atn.states[returnStateNumber];
			if (returnState.transitions.length !== 1 || !returnState.transitions[0].isEpsilon) return false;
			const returnStateTarget = returnState.transitions[0].target;
			if (returnState.constructor.stateType === ATNState.BLOCK_END && returnStateTarget === p) continue;
			if (returnState === blockEndState) continue;
			if (returnStateTarget === blockEndState) continue;
			if (returnStateTarget.constructor.stateType === ATNState.BLOCK_END && returnStateTarget.transitions.length === 1 && returnStateTarget.transitions[0].isEpsilon && returnStateTarget.transitions[0].target === p) continue;
			return false;
		}
		return true;
	}
	getEpsilonTarget(config, t, collectPredicates, inContext, fullCtx, treatEofAsEpsilon) {
		switch (t.transitionType) {
			case Transition.RULE: return this.ruleTransition(config, t);
			case Transition.PRECEDENCE: return this.precedenceTransition(config, t, collectPredicates, inContext, fullCtx);
			case Transition.PREDICATE: return this.predTransition(config, t, collectPredicates, inContext, fullCtx);
			case Transition.ACTION:
				if (_ParserATNSimulator.debug) {
					const at = t;
					const index = at.actionIndex === -1 ? 65535 : at.actionIndex;
					console.log("ACTION edge " + at.ruleIndex + ":" + index);
				}
				return ATNConfig.createWithConfig(t.target, config);
			case Transition.EPSILON: return ATNConfig.createWithConfig(t.target, config);
			case Transition.ATOM:
			case Transition.RANGE:
			case Transition.SET:
				if (treatEofAsEpsilon) {
					if (t.matches(Token.EOF, 0, 1)) return ATNConfig.createWithConfig(t.target, config);
				}
				return null;
			default: return null;
		}
	}
	precedenceTransition(config, pt, collectPredicates, inContext, fullCtx) {
		if (_ParserATNSimulator.debug) {
			console.log("PRED (collectPredicates=" + collectPredicates + ") " + pt.precedence + ">=_p, ctx dependent=true");
			if (this.parser !== null) console.log("context surrounding pred is " + arrayToString(this.parser.getRuleInvocationStack()));
		}
		let c = null;
		if (collectPredicates && inContext) {
			if (fullCtx && this.predictionState?.input) {
				const currentPosition = this.predictionState.input.index;
				this.predictionState.input.seek(this.predictionState.startIndex);
				const predSucceeds = pt.getPredicate().evaluate(this.parser, this.predictionState.outerContext);
				this.predictionState.input.seek(currentPosition);
				if (predSucceeds) c = ATNConfig.createWithConfig(pt.target, config);
			} else {
				const newSemCtx = SemanticContext.andContext(config.semanticContext, pt.getPredicate());
				c = ATNConfig.createWithSemanticContext(pt.target, config, newSemCtx);
			}
		} else c = ATNConfig.createWithConfig(pt.target, config);
		if (_ParserATNSimulator.debug) console.log("config from pred transition=" + c);
		return c;
	}
	predTransition(config, pt, collectPredicates, inContext, fullCtx) {
		if (_ParserATNSimulator.debug) {
			console.log("PRED (collectPredicates=" + collectPredicates + ") " + pt.ruleIndex + ":" + pt.predIndex + ", ctx dependent=" + pt.isCtxDependent);
			if (this.parser !== null) console.log("context surrounding pred is " + arrayToString(this.parser.getRuleInvocationStack()));
		}
		let c = null;
		if (collectPredicates && (pt.isCtxDependent && inContext || !pt.isCtxDependent)) {
			if (fullCtx && this.predictionState?.input) {
				const currentPosition = this.predictionState.input.index;
				this.predictionState.input.seek(this.predictionState.startIndex);
				const predSucceeds = pt.getPredicate().evaluate(this.parser, this.predictionState.outerContext);
				this.predictionState.input.seek(currentPosition);
				if (predSucceeds) c = ATNConfig.createWithConfig(pt.target, config);
			} else {
				const newSemCtx = SemanticContext.andContext(config.semanticContext, pt.getPredicate());
				c = ATNConfig.createWithSemanticContext(pt.target, config, newSemCtx);
			}
		} else c = ATNConfig.createWithConfig(pt.target, config);
		if (_ParserATNSimulator.debug) console.log("config from pred transition=" + c);
		return c;
	}
	ruleTransition(config, t) {
		if (_ParserATNSimulator.debug) console.log("CALL rule " + this.getRuleName(t.target.ruleIndex) + ", ctx=" + config.context);
		const returnState = t.followState;
		const newContext = createSingletonPredictionContext(config.context ?? void 0, returnState.stateNumber);
		return ATNConfig.createWithConfig(t.target, config, newContext);
	}
	getConflictingAlts(configs) {
		const altSets = PredictionMode.getConflictingAltSubsets(configs);
		return PredictionMode.getAlts(altSets);
	}
	getConflictingAltsOrUniqueAlt(configs) {
		let conflictingAlts;
		if (configs.uniqueAlt !== ATN.INVALID_ALT_NUMBER) {
			conflictingAlts = new BitSet();
			conflictingAlts.set(configs.uniqueAlt);
		} else conflictingAlts = configs.conflictingAlts;
		return conflictingAlts;
	}
	noViableAlt(input, outerContext, configs, startIndex) {
		return new NoViableAltException(this.parser, input, input.get(startIndex), input.LT(1), configs, outerContext);
	}
	addDFAEdge(dfa, from, t, to) {
		if (_ParserATNSimulator.debug) console.log("EDGE " + from + " -> " + to + " upon " + this.getTokenName(t));
		to = this.addDFAState(dfa, to);
		if (t < -1 || t > this.atn.maxTokenType) return to;
		if (_ParserATNSimulator.debug) console.log("DFA=\n" + dfa.toString(this.parser != null ? this.parser.vocabulary : Vocabulary.EMPTY_VOCABULARY));
		from.edges[t + 1] = to;
		return to;
	}
	addDFAState(dfa, newState) {
		if (newState === ATNSimulator.ERROR) return newState;
		const existing = dfa.getState(newState);
		if (existing !== null) return existing;
		if (!newState.configs.readOnly) {
			newState.configs.optimizeConfigs(this);
			newState.configs.setReadonly(true);
		}
		if (_ParserATNSimulator.traceATNSimulator) console.log("addDFAState new " + newState);
		dfa.addState(newState);
		return newState;
	}
	reportAttemptingFullContext(dfa, conflictingAlts, configs, startIndex, stopIndex) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.retryDebug) {
			const interval = new Interval(startIndex, stopIndex + 1);
			console.log("reportAttemptingFullContext decision=" + dfa.decision + ":" + configs + ", input=" + this.parser.tokenStream.getTextFromInterval(interval));
		}
		this.parser.errorListenerDispatch.reportAttemptingFullContext(this.parser, dfa, startIndex, stopIndex, conflictingAlts, configs);
	}
	reportContextSensitivity(dfa, prediction, configs, startIndex, stopIndex) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.retryDebug) {
			const interval = new Interval(startIndex, stopIndex + 1);
			console.log("reportContextSensitivity decision=" + dfa.decision + ":" + configs + ", input=" + this.parser.tokenStream.getTextFromInterval(interval));
		}
		this.parser.errorListenerDispatch.reportContextSensitivity(this.parser, dfa, startIndex, stopIndex, prediction, configs);
	}
	reportAmbiguity(dfa, D, startIndex, stopIndex, exact, ambigAlts, configs) {
		if (_ParserATNSimulator.debug || _ParserATNSimulator.retryDebug) {
			const interval = new Interval(startIndex, stopIndex + 1);
			console.log("reportAmbiguity " + ambigAlts + ":" + configs + ", input=" + this.parser.tokenStream.getTextFromInterval(interval));
		}
		this.parser.errorListenerDispatch.reportAmbiguity(this.parser, dfa, startIndex, stopIndex, exact, ambigAlts, configs);
	}
};
var PredictionContextCache = class {
	static {
		__name(this, "PredictionContextCache");
	}
	cache = new HashMap(ObjectEqualityComparator.instance);
	add(ctx) {
		if (ctx === EmptyPredictionContext.instance) return ctx;
		const existing = this.cache.get(ctx);
		if (existing) return existing;
		this.cache.set(ctx, ctx);
		return ctx;
	}
	get(ctx) {
		return this.cache.get(ctx);
	}
	get length() {
		return this.cache.size;
	}
};
var ProfilingATNSimulator = class extends ParserATNSimulator {
	static {
		__name(this, "ProfilingATNSimulator");
	}
	decisions;
	numDecisions = 0;
	currentDecision = 0;
	currentState;
	conflictingAltResolvedBySLL;
	sllStopIndex = 0;
	llStopIndex = 0;
	constructor(parser) {
		const sharedContextCache = parser.interpreter.sharedContextCache;
		super(parser, parser.interpreter.atn, parser.interpreter.decisionToDFA, sharedContextCache);
		if (sharedContextCache) {
			this.numDecisions = this.atn.decisionToState.length;
			this.decisions = new Array(this.numDecisions);
			for (let i = 0; i < this.numDecisions; i++) this.decisions[i] = new DecisionInfo(i);
		}
	}
	adaptivePredict(input, decision, outerContext) {
		try {
			this.sllStopIndex = -1;
			this.llStopIndex = -1;
			this.currentDecision = decision;
			const start = performance.now();
			const alt = super.adaptivePredict(input, decision, outerContext);
			const stop = performance.now();
			this.decisions[decision].timeInPrediction += stop - start;
			this.decisions[decision].invocations++;
			const sllLook = this.sllStopIndex - this.predictionState.startIndex + 1;
			this.decisions[decision].sllTotalLook += sllLook;
			this.decisions[decision].sllMinLook = this.decisions[decision].sllMinLook === 0 ? sllLook : Math.min(this.decisions[decision].sllMinLook, sllLook);
			if (sllLook > this.decisions[decision].sllMaxLook) {
				this.decisions[decision].sllMaxLook = sllLook;
				this.decisions[decision].sllMaxLookEvent = {
					decision,
					configs: null,
					predictedAlt: alt,
					input,
					startIndex: this.predictionState.startIndex,
					stopIndex: this.sllStopIndex,
					fullCtx: false
				};
			}
			if (this.llStopIndex >= 0) {
				const llLook = this.llStopIndex - this.predictionState.startIndex + 1;
				this.decisions[decision].llTotalLook += llLook;
				this.decisions[decision].llMinLook = this.decisions[decision].llMinLook === 0 ? llLook : Math.min(this.decisions[decision].llMinLook, llLook);
				if (llLook > this.decisions[decision].llMaxLook) {
					this.decisions[decision].llMaxLook = llLook;
					this.decisions[decision].llMaxLookEvent = {
						decision,
						configs: null,
						predictedAlt: alt,
						input,
						startIndex: this.predictionState.startIndex,
						stopIndex: this.llStopIndex,
						fullCtx: true
					};
				}
			}
			return alt;
		} finally {
			this.currentDecision = -1;
		}
	}
	getExistingTargetState(previousD, t) {
		this.sllStopIndex = this.predictionState.input.index;
		const existingTargetState = super.getExistingTargetState(previousD, t);
		if (existingTargetState !== void 0) {
			this.decisions[this.currentDecision].sllDFATransitions++;
			if (existingTargetState === ATNSimulator.ERROR) this.decisions[this.currentDecision].errors.push({
				decision: this.currentDecision,
				configs: previousD.configs,
				input: this.predictionState.input,
				startIndex: this.predictionState.startIndex,
				stopIndex: this.sllStopIndex,
				fullCtx: false
			});
		}
		this.currentState = existingTargetState;
		return existingTargetState;
	}
	computeTargetState(dfa, previousD, t) {
		const state = super.computeTargetState(dfa, previousD, t);
		this.currentState = state;
		return state;
	}
	computeReachSet(closure, t, fullCtx) {
		if (fullCtx && this.predictionState?.input) this.llStopIndex = this.predictionState.input.index;
		const reachConfigs = super.computeReachSet(closure, t, fullCtx);
		if (this.predictionState?.input) {
			if (fullCtx) {
				this.decisions[this.currentDecision].llATNTransitions++;
				if (reachConfigs === null) this.decisions[this.currentDecision].errors.push({
					decision: this.currentDecision,
					configs: closure,
					input: this.predictionState.input,
					startIndex: this.predictionState.startIndex,
					stopIndex: this.sllStopIndex,
					fullCtx: true
				});
			} else {
				this.decisions[this.currentDecision].sllATNTransitions++;
				if (reachConfigs === null) this.decisions[this.currentDecision].errors.push({
					decision: this.currentDecision,
					configs: closure,
					input: this.predictionState.input,
					startIndex: this.predictionState.startIndex,
					stopIndex: this.sllStopIndex,
					fullCtx: false
				});
			}
		}
		return reachConfigs;
	}
	reportAttemptingFullContext(dfa, conflictingAlts, configs, startIndex, stopIndex) {
		if (conflictingAlts !== null) this.conflictingAltResolvedBySLL = conflictingAlts.nextSetBit(0);
		else this.conflictingAltResolvedBySLL = configs.getAlts().nextSetBit(0);
		this.decisions[this.currentDecision].llFallback++;
		if (conflictingAlts) super.reportAttemptingFullContext(dfa, conflictingAlts, configs, startIndex, stopIndex);
	}
	reportContextSensitivity(dfa, prediction, configs, startIndex, stopIndex) {
		if (prediction !== this.conflictingAltResolvedBySLL && this.predictionState.input) this.decisions[this.currentDecision].contextSensitivities.push({
			decision: this.currentDecision,
			configs,
			input: this.predictionState.input,
			startIndex,
			stopIndex,
			fullCtx: true
		});
		super.reportContextSensitivity(dfa, prediction, configs, startIndex, stopIndex);
	}
	reportAmbiguity(dfa, state, startIndex, stopIndex, exact, ambigAlts, configs) {
		let prediction;
		if (ambigAlts) prediction = ambigAlts.nextSetBit(0);
		else prediction = configs.getAlts().nextSetBit(0);
		if (this.predictionState?.input) {
			if (configs.fullCtx && prediction !== this.conflictingAltResolvedBySLL) this.decisions[this.currentDecision].contextSensitivities.push({
				decision: this.currentDecision,
				configs,
				input: this.predictionState.input,
				startIndex,
				stopIndex,
				fullCtx: true
			});
			this.decisions[this.currentDecision].ambiguities.push({
				ambigAlts,
				decision: this.currentDecision,
				configs,
				input: this.predictionState.input,
				startIndex,
				stopIndex,
				fullCtx: configs.fullCtx
			});
		}
		super.reportAmbiguity(dfa, state, startIndex, stopIndex, exact, ambigAlts, configs);
	}
	getDecisionInfo() {
		return this.decisions;
	}
	getCurrentState() {
		return this.currentState;
	}
};
var PredPrediction;
((PredPrediction2) => {
	PredPrediction2.toString = /* @__PURE__ */ __name((prediction) => {
		return `(${prediction.pred}, ${prediction.alt})`;
	}, "toString");
})(PredPrediction || (PredPrediction = {}));
var ParseCancellationException = class extends Error {
	static {
		__name(this, "ParseCancellationException");
	}
	constructor(e) {
		super();
		this.cause = e;
	}
};
var InterpreterDataReader = class {
	static {
		__name(this, "InterpreterDataReader");
	}
	static parseInterpreterData(source) {
		const ruleNames = [];
		const channels = [];
		const modes = [];
		const literalNames = [];
		const symbolicNames = [];
		const lines = source.split("\n");
		let index = 0;
		let line = lines[index++];
		if (line !== "token literal names:") throw new Error("Unexpected data entry");
		do {
			line = lines[index++];
			if (line.length === 0) break;
			literalNames.push(line === "null" ? null : line);
		} while (true);
		line = lines[index++];
		if (line !== "token symbolic names:") throw new Error("Unexpected data entry");
		do {
			line = lines[index++];
			if (line.length === 0) break;
			symbolicNames.push(line === "null" ? null : line);
		} while (true);
		line = lines[index++];
		if (line !== "rule names:") throw new Error("Unexpected data entry");
		do {
			line = lines[index++];
			if (line.length === 0) break;
			ruleNames.push(line);
		} while (true);
		line = lines[index++];
		if (line === "channel names:") {
			do {
				line = lines[index++];
				if (line.length === 0) break;
				channels.push(line);
			} while (true);
			line = lines[index++];
			if (line !== "mode names:") throw new Error("Unexpected data entry");
			do {
				line = lines[index++];
				if (line.length === 0) break;
				modes.push(line);
			} while (true);
		}
		line = lines[index++];
		if (line !== "atn:") throw new Error("Unexpected data entry");
		line = lines[index++];
		const elements = line.split(",");
		let value;
		const serializedATN = [];
		for (let i = 0; i < elements.length; ++i) {
			const element = elements[i];
			if (element.startsWith("[")) value = Number(element.substring(1).trim());
			else if (element.endsWith("]")) value = Number(element.substring(0, element.length - 1).trim());
			else value = Number(element.trim());
			serializedATN[i] = value;
		}
		return {
			atn: new ATNDeserializer().deserialize(serializedATN),
			vocabulary: new Vocabulary(literalNames, symbolicNames, []),
			ruleNames,
			channels: channels.length > 0 ? channels : void 0,
			modes: modes.length > 0 ? modes : void 0
		};
	}
};
var AbstractParseTreeVisitor = class {
	static {
		__name(this, "AbstractParseTreeVisitor");
	}
	visit(tree) {
		return tree.accept(this);
	}
	visitChildren(node) {
		let result = this.defaultResult();
		const n2 = node.getChildCount();
		for (let i = 0; i < n2; i++) {
			if (!this.shouldVisitNextChild(node, result)) break;
			const c = node.getChild(i);
			if (c) {
				const childResult = c.accept(this);
				result = this.aggregateResult(result, childResult);
			}
		}
		return result;
	}
	visitTerminal(_node) {
		return this.defaultResult();
	}
	visitErrorNode(_node) {
		return this.defaultResult();
	}
	defaultResult() {
		return null;
	}
	shouldVisitNextChild(_node, _currentResult) {
		return true;
	}
	aggregateResult(aggregate, nextResult) {
		return nextResult;
	}
};
var ParseTreeWalker = class _ParseTreeWalker {
	static {
		__name(this, "ParseTreeWalker");
	}
	static DEFAULT = new _ParseTreeWalker();
	walk(listener, t) {
		if (t instanceof ErrorNode) listener.visitErrorNode(t);
		else if (t instanceof TerminalNode) listener.visitTerminal(t);
		else {
			const r = t;
			this.enterRule(listener, r);
			for (let i = 0; i < t.getChildCount(); i++) this.walk(listener, t.getChild(i));
			this.exitRule(listener, r);
		}
	}
	enterRule(listener, r) {
		const ctx = r.ruleContext;
		listener.enterEveryRule(ctx);
		ctx.enterRule(listener);
	}
	exitRule(listener, r) {
		const ctx = r.ruleContext;
		ctx.exitRule(listener);
		listener.exitEveryRule(ctx);
	}
};
var CharStream;
((CharStream2) => {
	CharStream2.fromString = /* @__PURE__ */ __name((str) => {
		return new CharStreamImpl(str);
	}, "fromString");
})(CharStream || (CharStream = {}));
var CharStreamImpl = class {
	static {
		__name(this, "CharStreamImpl");
	}
	name = "";
	index = 0;
	data;
	constructor(input) {
		const codePoints = [];
		for (const char of input) codePoints.push(char.codePointAt(0));
		this.data = new Uint32Array(codePoints);
	}
	reset() {
		this.index = 0;
	}
	consume() {
		if (this.index >= this.data.length) throw new Error("cannot consume EOF");
		this.index += 1;
	}
	LA(offset) {
		if (offset === 0) return 0;
		if (offset < 0) offset += 1;
		const pos = this.index + offset - 1;
		if (pos < 0 || pos >= this.data.length) return Token.EOF;
		return this.data[pos];
	}
	mark() {
		return -1;
	}
	release(_marker) {}
	seek(index) {
		if (index <= this.index) {
			this.index = index;
			return;
		}
		this.index = Math.min(index, this.data.length);
	}
	getTextFromRange(start, stop) {
		stop = stop ?? this.data.length - 1;
		if (stop >= this.data.length) stop = this.data.length - 1;
		if (start >= this.data.length) return "";
		return this.stringFromRange(start, stop + 1);
	}
	getTextFromInterval(interval) {
		const start = interval.start;
		let stop = interval.stop;
		if (stop >= this.data.length) stop = this.data.length - 1;
		if (start >= this.data.length) return "";
		return this.stringFromRange(start, stop + 1);
	}
	toString() {
		return this.stringFromRange(0);
	}
	get size() {
		return this.data.length;
	}
	getSourceName() {
		if (this.name) return this.name;
		return IntStream.UNKNOWN_SOURCE_NAME;
	}
	stringFromRange(start, stop) {
		const data = this.data.slice(start, stop);
		let result = "";
		data.forEach((value) => {
			result += String.fromCodePoint(value);
		});
		return result;
	}
};
var isWritableToken = /* @__PURE__ */ __name((candidate) => {
	return candidate.setText !== void 0;
}, "isWritableToken");
var BufferedTokenStream = class {
	static {
		__name(this, "BufferedTokenStream");
	}
	tokenSource;
	tokens = [];
	p = -1;
	fetchedEOF = false;
	constructor(tokenSource) {
		this.tokenSource = tokenSource;
	}
	mark() {
		return 0;
	}
	release(_marker) {}
	reset() {
		this.seek(0);
	}
	seek(index) {
		this.lazyInit();
		this.p = this.adjustSeekIndex(index);
	}
	get size() {
		return this.tokens.length;
	}
	get index() {
		return this.p;
	}
	get(index) {
		this.lazyInit();
		return this.tokens[index];
	}
	consume() {
		let skipEofCheck = false;
		if (this.p >= 0) {
			if (this.fetchedEOF) skipEofCheck = this.p < this.tokens.length - 1;
			else skipEofCheck = this.p < this.tokens.length;
		} else skipEofCheck = false;
		if (!skipEofCheck && this.LA(1) === Token.EOF) throw new Error("cannot consume EOF");
		if (this.sync(this.p + 1)) this.p = this.adjustSeekIndex(this.p + 1);
	}
	sync(i) {
		const n2 = i - this.tokens.length + 1;
		if (n2 > 0) return this.fetch(n2) >= n2;
		return true;
	}
	fetch(n2) {
		if (this.fetchedEOF) return 0;
		for (let i = 0; i < n2; i++) {
			const t = this.tokenSource.nextToken();
			if (isWritableToken(t)) t.tokenIndex = this.tokens.length;
			this.tokens.push(t);
			if (t.type === Token.EOF) {
				this.fetchedEOF = true;
				return i + 1;
			}
		}
		return n2;
	}
	getTokens(start, stop, types) {
		this.lazyInit();
		if (start === void 0 && stop === void 0) return this.tokens;
		start ??= 0;
		if (stop === void 0) stop = this.tokens.length - 1;
		if (start < 0 || stop >= this.tokens.length || stop < 0 || start >= this.tokens.length) throw new RangeError("start " + start + " or stop " + stop + " not in 0.." + (this.tokens.length - 1));
		if (start > stop) return [];
		if (types === void 0) return this.tokens.slice(start, stop + 1);
		const subset = [];
		if (stop >= this.tokens.length) stop = this.tokens.length - 1;
		for (let i = start; i < stop; i++) {
			const t = this.tokens[i];
			if (t.type === Token.EOF) {
				subset.push(t);
				break;
			}
			if (types.has(t.type)) subset.push(t);
		}
		return subset;
	}
	LA(k) {
		return this.LT(k)?.type ?? Token.INVALID_TYPE;
	}
	LB(k) {
		if (this.p - k < 0) return null;
		return this.tokens[this.p - k];
	}
	LT(k) {
		this.lazyInit();
		if (k === 0) return null;
		if (k < 0) return this.LB(-k);
		const i = this.p + k - 1;
		this.sync(i);
		if (i >= this.tokens.length) return this.tokens[this.tokens.length - 1];
		return this.tokens[i];
	}
	adjustSeekIndex(i) {
		return i;
	}
	lazyInit() {
		if (this.p === -1) this.setup();
	}
	setup() {
		this.sync(0);
		this.p = this.adjustSeekIndex(0);
	}
	setTokenSource(tokenSource) {
		this.tokenSource = tokenSource;
		this.tokens = [];
		this.p = -1;
		this.fetchedEOF = false;
	}
	nextTokenOnChannel(i, channel) {
		this.sync(i);
		if (i >= this.tokens.length) return -1;
		let token = this.tokens[i];
		while (token.channel !== channel) {
			if (token.type === Token.EOF) return -1;
			i += 1;
			this.sync(i);
			token = this.tokens[i];
		}
		return i;
	}
	previousTokenOnChannel(i, channel) {
		if (i >= this.tokens.length) return this.tokens.length - 1;
		while (i >= 0) {
			const token = this.tokens[i];
			if (token.type === Token.EOF || token.channel === channel) return i;
			--i;
		}
		return i;
	}
	getHiddenTokensToRight(tokenIndex, channel) {
		if (channel === void 0) channel = -1;
		this.lazyInit();
		if (tokenIndex < 0 || tokenIndex >= this.tokens.length) throw new Error(`${tokenIndex} not in 0..${this.tokens.length - 1}`);
		const nextOnChannel = this.nextTokenOnChannel(tokenIndex + 1, Lexer.DEFAULT_TOKEN_CHANNEL);
		const from = tokenIndex + 1;
		const to = nextOnChannel === -1 ? this.tokens.length - 1 : nextOnChannel;
		return this.filterForChannel(from, to, channel);
	}
	getHiddenTokensToLeft(tokenIndex, channel) {
		if (channel === void 0) channel = -1;
		this.lazyInit();
		if (tokenIndex < 0 || tokenIndex >= this.tokens.length) throw new Error(`${tokenIndex} not in 0..${this.tokens.length - 1}`);
		const prevOnChannel = this.previousTokenOnChannel(tokenIndex - 1, Lexer.DEFAULT_TOKEN_CHANNEL);
		if (prevOnChannel === tokenIndex - 1) return;
		const from = prevOnChannel + 1;
		const to = tokenIndex - 1;
		return this.filterForChannel(from, to, channel);
	}
	filterForChannel(left, right, channel) {
		const hidden = [];
		for (let i = left; i < right + 1; i++) {
			const t = this.tokens[i];
			if (channel === -1) {
				if (t.channel !== Lexer.DEFAULT_TOKEN_CHANNEL) hidden.push(t);
			} else if (t.channel === channel) hidden.push(t);
		}
		if (hidden.length === 0) return;
		return hidden;
	}
	getSourceName() {
		return this.tokenSource.sourceName;
	}
	getText() {
		return this.getTextFromInterval(Interval.of(0, this.size - 1));
	}
	getTextFromInterval(interval) {
		const start = interval.start;
		let stop = interval.stop;
		if (start < 0 || stop < 0) return "";
		this.sync(stop);
		if (stop >= this.tokens.length) stop = this.tokens.length - 1;
		let result = "";
		for (let i = start; i <= stop; ++i) {
			const t = this.tokens[i];
			if (t.type === Token.EOF) break;
			result += t.text;
		}
		return result;
	}
	getTextFromContext(ctx) {
		return this.getTextFromInterval(ctx.getSourceInterval());
	}
	getTextFromRange(start, stop) {
		if (start !== null && stop !== null) return this.getTextFromInterval(Interval.of(start.tokenIndex, stop.tokenIndex));
		return "";
	}
	fill() {
		this.lazyInit();
		while (this.fetch(1e3) === 1e3);
	}
	setLine(line) {
		this.tokenSource.line = line;
	}
	setColumn(column) {
		this.tokenSource.column = column;
	}
};
var CommonTokenStream = class extends BufferedTokenStream {
	static {
		__name(this, "CommonTokenStream");
	}
	channel = Token.DEFAULT_CHANNEL;
	constructor(lexer, channel) {
		super(lexer);
		this.channel = channel ?? Token.DEFAULT_CHANNEL;
	}
	adjustSeekIndex(i) {
		return this.nextTokenOnChannel(i, this.channel);
	}
	LB(k) {
		if (k === 0 || this.index - k < 0) return null;
		let i = this.index;
		let n2 = 1;
		while (n2 <= k) {
			i = this.previousTokenOnChannel(i - 1, this.channel);
			n2 += 1;
		}
		if (i < 0) return null;
		return this.tokens[i];
	}
	LT(k) {
		this.lazyInit();
		if (k === 0) return null;
		if (k < 0) return this.LB(-k);
		let i = this.index;
		let n2 = 1;
		while (n2 < k) {
			if (this.sync(i + 1)) i = this.nextTokenOnChannel(i + 1, this.channel);
			n2 += 1;
		}
		return this.tokens[i];
	}
	getNumberOfOnChannelTokens() {
		let n2 = 0;
		this.fill();
		for (const t of this.tokens) {
			if (t.channel === this.channel) n2 += 1;
			if (t.type === Token.EOF) break;
		}
		return n2;
	}
};
var XPathLexer = class _XPathLexer extends Lexer {
	static {
		__name(this, "XPathLexer");
	}
	static TOKEN_REF = 1;
	static RULE_REF = 2;
	static ANYWHERE = 3;
	static ROOT = 4;
	static WILDCARD = 5;
	static BANG = 6;
	static ID = 7;
	static STRING = 8;
	static channelNames = ["DEFAULT_TOKEN_CHANNEL", "HIDDEN"];
	static literalNames = [
		null,
		null,
		null,
		"'//'",
		"'/'",
		"'*'",
		"'!'"
	];
	static symbolicNames = [
		null,
		"TOKEN_REF",
		"RULE_REF",
		"ANYWHERE",
		"ROOT",
		"WILDCARD",
		"BANG",
		"ID",
		"STRING"
	];
	static modeNames = ["DEFAULT_MODE"];
	static ruleNames = [
		"ANYWHERE",
		"ROOT",
		"WILDCARD",
		"BANG",
		"ID",
		"NameChar",
		"NameStartChar",
		"STRING"
	];
	constructor(input) {
		super(input);
		this.interpreter = new LexerATNSimulator(this, _XPathLexer._ATN, _XPathLexer.decisionsToDFA, new PredictionContextCache());
	}
	get grammarFileName() {
		return "XPathLexer.g4";
	}
	get literalNames() {
		return _XPathLexer.literalNames;
	}
	get symbolicNames() {
		return _XPathLexer.symbolicNames;
	}
	get ruleNames() {
		return _XPathLexer.ruleNames;
	}
	get serializedATN() {
		return _XPathLexer._serializedATN;
	}
	get channelNames() {
		return _XPathLexer.channelNames;
	}
	get modeNames() {
		return _XPathLexer.modeNames;
	}
	action(localContext, ruleIndex, actionIndex) {
		switch (ruleIndex) {
			case 4: this.ID_action(localContext, actionIndex);
		}
	}
	ID_action(localContext, actionIndex) {
		switch (actionIndex) {
			case 0:
				const text = this.text;
				if (text.charAt(0) === text.charAt(0).toUpperCase()) this.type = _XPathLexer.TOKEN_REF;
				else this.type = _XPathLexer.RULE_REF;
		}
	}
	static _serializedATN = [
		4,
		0,
		8,
		48,
		6,
		-1,
		2,
		0,
		7,
		0,
		2,
		1,
		7,
		1,
		2,
		2,
		7,
		2,
		2,
		3,
		7,
		3,
		2,
		4,
		7,
		4,
		2,
		5,
		7,
		5,
		2,
		6,
		7,
		6,
		2,
		7,
		7,
		7,
		1,
		0,
		1,
		0,
		1,
		0,
		1,
		1,
		1,
		1,
		1,
		2,
		1,
		2,
		1,
		3,
		1,
		3,
		1,
		4,
		1,
		4,
		5,
		4,
		29,
		8,
		4,
		10,
		4,
		12,
		4,
		32,
		9,
		4,
		1,
		4,
		1,
		4,
		1,
		5,
		1,
		5,
		1,
		6,
		1,
		6,
		1,
		7,
		1,
		7,
		5,
		7,
		42,
		8,
		7,
		10,
		7,
		12,
		7,
		45,
		9,
		7,
		1,
		7,
		1,
		7,
		1,
		43,
		0,
		8,
		1,
		3,
		3,
		4,
		5,
		5,
		7,
		6,
		9,
		7,
		11,
		0,
		13,
		0,
		15,
		8,
		1,
		0,
		2,
		784,
		0,
		0,
		8,
		14,
		27,
		48,
		57,
		65,
		90,
		95,
		95,
		97,
		122,
		127,
		159,
		170,
		170,
		173,
		173,
		181,
		181,
		186,
		186,
		192,
		214,
		216,
		246,
		248,
		705,
		710,
		721,
		736,
		740,
		748,
		748,
		750,
		750,
		768,
		884,
		886,
		887,
		890,
		893,
		895,
		895,
		902,
		902,
		904,
		906,
		908,
		908,
		910,
		929,
		931,
		1013,
		1015,
		1153,
		1155,
		1159,
		1162,
		1327,
		1329,
		1366,
		1369,
		1369,
		1376,
		1416,
		1425,
		1469,
		1471,
		1471,
		1473,
		1474,
		1476,
		1477,
		1479,
		1479,
		1488,
		1514,
		1519,
		1522,
		1536,
		1541,
		1552,
		1562,
		1564,
		1564,
		1568,
		1641,
		1646,
		1747,
		1749,
		1757,
		1759,
		1768,
		1770,
		1788,
		1791,
		1791,
		1807,
		1866,
		1869,
		1969,
		1984,
		2037,
		2042,
		2042,
		2045,
		2045,
		2048,
		2093,
		2112,
		2139,
		2144,
		2154,
		2160,
		2183,
		2185,
		2190,
		2192,
		2193,
		2200,
		2403,
		2406,
		2415,
		2417,
		2435,
		2437,
		2444,
		2447,
		2448,
		2451,
		2472,
		2474,
		2480,
		2482,
		2482,
		2486,
		2489,
		2492,
		2500,
		2503,
		2504,
		2507,
		2510,
		2519,
		2519,
		2524,
		2525,
		2527,
		2531,
		2534,
		2545,
		2556,
		2556,
		2558,
		2558,
		2561,
		2563,
		2565,
		2570,
		2575,
		2576,
		2579,
		2600,
		2602,
		2608,
		2610,
		2611,
		2613,
		2614,
		2616,
		2617,
		2620,
		2620,
		2622,
		2626,
		2631,
		2632,
		2635,
		2637,
		2641,
		2641,
		2649,
		2652,
		2654,
		2654,
		2662,
		2677,
		2689,
		2691,
		2693,
		2701,
		2703,
		2705,
		2707,
		2728,
		2730,
		2736,
		2738,
		2739,
		2741,
		2745,
		2748,
		2757,
		2759,
		2761,
		2763,
		2765,
		2768,
		2768,
		2784,
		2787,
		2790,
		2799,
		2809,
		2815,
		2817,
		2819,
		2821,
		2828,
		2831,
		2832,
		2835,
		2856,
		2858,
		2864,
		2866,
		2867,
		2869,
		2873,
		2876,
		2884,
		2887,
		2888,
		2891,
		2893,
		2901,
		2903,
		2908,
		2909,
		2911,
		2915,
		2918,
		2927,
		2929,
		2929,
		2946,
		2947,
		2949,
		2954,
		2958,
		2960,
		2962,
		2965,
		2969,
		2970,
		2972,
		2972,
		2974,
		2975,
		2979,
		2980,
		2984,
		2986,
		2990,
		3001,
		3006,
		3010,
		3014,
		3016,
		3018,
		3021,
		3024,
		3024,
		3031,
		3031,
		3046,
		3055,
		3072,
		3084,
		3086,
		3088,
		3090,
		3112,
		3114,
		3129,
		3132,
		3140,
		3142,
		3144,
		3146,
		3149,
		3157,
		3158,
		3160,
		3162,
		3165,
		3165,
		3168,
		3171,
		3174,
		3183,
		3200,
		3203,
		3205,
		3212,
		3214,
		3216,
		3218,
		3240,
		3242,
		3251,
		3253,
		3257,
		3260,
		3268,
		3270,
		3272,
		3274,
		3277,
		3285,
		3286,
		3293,
		3294,
		3296,
		3299,
		3302,
		3311,
		3313,
		3315,
		3328,
		3340,
		3342,
		3344,
		3346,
		3396,
		3398,
		3400,
		3402,
		3406,
		3412,
		3415,
		3423,
		3427,
		3430,
		3439,
		3450,
		3455,
		3457,
		3459,
		3461,
		3478,
		3482,
		3505,
		3507,
		3515,
		3517,
		3517,
		3520,
		3526,
		3530,
		3530,
		3535,
		3540,
		3542,
		3542,
		3544,
		3551,
		3558,
		3567,
		3570,
		3571,
		3585,
		3642,
		3648,
		3662,
		3664,
		3673,
		3713,
		3714,
		3716,
		3716,
		3718,
		3722,
		3724,
		3747,
		3749,
		3749,
		3751,
		3773,
		3776,
		3780,
		3782,
		3782,
		3784,
		3790,
		3792,
		3801,
		3804,
		3807,
		3840,
		3840,
		3864,
		3865,
		3872,
		3881,
		3893,
		3893,
		3895,
		3895,
		3897,
		3897,
		3902,
		3911,
		3913,
		3948,
		3953,
		3972,
		3974,
		3991,
		3993,
		4028,
		4038,
		4038,
		4096,
		4169,
		4176,
		4253,
		4256,
		4293,
		4295,
		4295,
		4301,
		4301,
		4304,
		4346,
		4348,
		4680,
		4682,
		4685,
		4688,
		4694,
		4696,
		4696,
		4698,
		4701,
		4704,
		4744,
		4746,
		4749,
		4752,
		4784,
		4786,
		4789,
		4792,
		4798,
		4800,
		4800,
		4802,
		4805,
		4808,
		4822,
		4824,
		4880,
		4882,
		4885,
		4888,
		4954,
		4957,
		4959,
		4992,
		5007,
		5024,
		5109,
		5112,
		5117,
		5121,
		5740,
		5743,
		5759,
		5761,
		5786,
		5792,
		5866,
		5870,
		5880,
		5888,
		5909,
		5919,
		5940,
		5952,
		5971,
		5984,
		5996,
		5998,
		6e3,
		6002,
		6003,
		6016,
		6099,
		6103,
		6103,
		6108,
		6109,
		6112,
		6121,
		6155,
		6169,
		6176,
		6264,
		6272,
		6314,
		6320,
		6389,
		6400,
		6430,
		6432,
		6443,
		6448,
		6459,
		6470,
		6509,
		6512,
		6516,
		6528,
		6571,
		6576,
		6601,
		6608,
		6617,
		6656,
		6683,
		6688,
		6750,
		6752,
		6780,
		6783,
		6793,
		6800,
		6809,
		6823,
		6823,
		6832,
		6845,
		6847,
		6862,
		6912,
		6988,
		6992,
		7001,
		7019,
		7027,
		7040,
		7155,
		7168,
		7223,
		7232,
		7241,
		7245,
		7293,
		7296,
		7304,
		7312,
		7354,
		7357,
		7359,
		7376,
		7378,
		7380,
		7418,
		7424,
		7957,
		7960,
		7965,
		7968,
		8005,
		8008,
		8013,
		8016,
		8023,
		8025,
		8025,
		8027,
		8027,
		8029,
		8029,
		8031,
		8061,
		8064,
		8116,
		8118,
		8124,
		8126,
		8126,
		8130,
		8132,
		8134,
		8140,
		8144,
		8147,
		8150,
		8155,
		8160,
		8172,
		8178,
		8180,
		8182,
		8188,
		8203,
		8207,
		8234,
		8238,
		8255,
		8256,
		8276,
		8276,
		8288,
		8292,
		8294,
		8303,
		8305,
		8305,
		8319,
		8319,
		8336,
		8348,
		8400,
		8412,
		8417,
		8417,
		8421,
		8432,
		8450,
		8450,
		8455,
		8455,
		8458,
		8467,
		8469,
		8469,
		8473,
		8477,
		8484,
		8484,
		8486,
		8486,
		8488,
		8488,
		8490,
		8493,
		8495,
		8505,
		8508,
		8511,
		8517,
		8521,
		8526,
		8526,
		8544,
		8584,
		11264,
		11492,
		11499,
		11507,
		11520,
		11557,
		11559,
		11559,
		11565,
		11565,
		11568,
		11623,
		11631,
		11631,
		11647,
		11670,
		11680,
		11686,
		11688,
		11694,
		11696,
		11702,
		11704,
		11710,
		11712,
		11718,
		11720,
		11726,
		11728,
		11734,
		11736,
		11742,
		11744,
		11775,
		11823,
		11823,
		12293,
		12295,
		12321,
		12335,
		12337,
		12341,
		12344,
		12348,
		12353,
		12438,
		12441,
		12442,
		12445,
		12447,
		12449,
		12538,
		12540,
		12543,
		12549,
		12591,
		12593,
		12686,
		12704,
		12735,
		12784,
		12799,
		13312,
		19903,
		19968,
		42124,
		42192,
		42237,
		42240,
		42508,
		42512,
		42539,
		42560,
		42607,
		42612,
		42621,
		42623,
		42737,
		42775,
		42783,
		42786,
		42888,
		42891,
		42954,
		42960,
		42961,
		42963,
		42963,
		42965,
		42969,
		42994,
		43047,
		43052,
		43052,
		43072,
		43123,
		43136,
		43205,
		43216,
		43225,
		43232,
		43255,
		43259,
		43259,
		43261,
		43309,
		43312,
		43347,
		43360,
		43388,
		43392,
		43456,
		43471,
		43481,
		43488,
		43518,
		43520,
		43574,
		43584,
		43597,
		43600,
		43609,
		43616,
		43638,
		43642,
		43714,
		43739,
		43741,
		43744,
		43759,
		43762,
		43766,
		43777,
		43782,
		43785,
		43790,
		43793,
		43798,
		43808,
		43814,
		43816,
		43822,
		43824,
		43866,
		43868,
		43881,
		43888,
		44010,
		44012,
		44013,
		44016,
		44025,
		44032,
		55203,
		55216,
		55238,
		55243,
		55291,
		63744,
		64109,
		64112,
		64217,
		64256,
		64262,
		64275,
		64279,
		64285,
		64296,
		64298,
		64310,
		64312,
		64316,
		64318,
		64318,
		64320,
		64321,
		64323,
		64324,
		64326,
		64433,
		64467,
		64829,
		64848,
		64911,
		64914,
		64967,
		65008,
		65019,
		65024,
		65039,
		65056,
		65071,
		65075,
		65076,
		65101,
		65103,
		65136,
		65140,
		65142,
		65276,
		65279,
		65279,
		65296,
		65305,
		65313,
		65338,
		65343,
		65343,
		65345,
		65370,
		65382,
		65470,
		65474,
		65479,
		65482,
		65487,
		65490,
		65495,
		65498,
		65500,
		65529,
		65531,
		65536,
		65547,
		65549,
		65574,
		65576,
		65594,
		65596,
		65597,
		65599,
		65613,
		65616,
		65629,
		65664,
		65786,
		65856,
		65908,
		66045,
		66045,
		66176,
		66204,
		66208,
		66256,
		66272,
		66272,
		66304,
		66335,
		66349,
		66378,
		66384,
		66426,
		66432,
		66461,
		66464,
		66499,
		66504,
		66511,
		66513,
		66517,
		66560,
		66717,
		66720,
		66729,
		66736,
		66771,
		66776,
		66811,
		66816,
		66855,
		66864,
		66915,
		66928,
		66938,
		66940,
		66954,
		66956,
		66962,
		66964,
		66965,
		66967,
		66977,
		66979,
		66993,
		66995,
		67001,
		67003,
		67004,
		67072,
		67382,
		67392,
		67413,
		67424,
		67431,
		67456,
		67461,
		67463,
		67504,
		67506,
		67514,
		67584,
		67589,
		67592,
		67592,
		67594,
		67637,
		67639,
		67640,
		67644,
		67644,
		67647,
		67669,
		67680,
		67702,
		67712,
		67742,
		67808,
		67826,
		67828,
		67829,
		67840,
		67861,
		67872,
		67897,
		67968,
		68023,
		68030,
		68031,
		68096,
		68099,
		68101,
		68102,
		68108,
		68115,
		68117,
		68119,
		68121,
		68149,
		68152,
		68154,
		68159,
		68159,
		68192,
		68220,
		68224,
		68252,
		68288,
		68295,
		68297,
		68326,
		68352,
		68405,
		68416,
		68437,
		68448,
		68466,
		68480,
		68497,
		68608,
		68680,
		68736,
		68786,
		68800,
		68850,
		68864,
		68903,
		68912,
		68921,
		69248,
		69289,
		69291,
		69292,
		69296,
		69297,
		69373,
		69404,
		69415,
		69415,
		69424,
		69456,
		69488,
		69509,
		69552,
		69572,
		69600,
		69622,
		69632,
		69702,
		69734,
		69749,
		69759,
		69818,
		69821,
		69821,
		69826,
		69826,
		69837,
		69837,
		69840,
		69864,
		69872,
		69881,
		69888,
		69940,
		69942,
		69951,
		69956,
		69959,
		69968,
		70003,
		70006,
		70006,
		70016,
		70084,
		70089,
		70092,
		70094,
		70106,
		70108,
		70108,
		70144,
		70161,
		70163,
		70199,
		70206,
		70209,
		70272,
		70278,
		70280,
		70280,
		70282,
		70285,
		70287,
		70301,
		70303,
		70312,
		70320,
		70378,
		70384,
		70393,
		70400,
		70403,
		70405,
		70412,
		70415,
		70416,
		70419,
		70440,
		70442,
		70448,
		70450,
		70451,
		70453,
		70457,
		70459,
		70468,
		70471,
		70472,
		70475,
		70477,
		70480,
		70480,
		70487,
		70487,
		70493,
		70499,
		70502,
		70508,
		70512,
		70516,
		70656,
		70730,
		70736,
		70745,
		70750,
		70753,
		70784,
		70853,
		70855,
		70855,
		70864,
		70873,
		71040,
		71093,
		71096,
		71104,
		71128,
		71133,
		71168,
		71232,
		71236,
		71236,
		71248,
		71257,
		71296,
		71352,
		71360,
		71369,
		71424,
		71450,
		71453,
		71467,
		71472,
		71481,
		71488,
		71494,
		71680,
		71738,
		71840,
		71913,
		71935,
		71942,
		71945,
		71945,
		71948,
		71955,
		71957,
		71958,
		71960,
		71989,
		71991,
		71992,
		71995,
		72003,
		72016,
		72025,
		72096,
		72103,
		72106,
		72151,
		72154,
		72161,
		72163,
		72164,
		72192,
		72254,
		72263,
		72263,
		72272,
		72345,
		72349,
		72349,
		72368,
		72440,
		72704,
		72712,
		72714,
		72758,
		72760,
		72768,
		72784,
		72793,
		72818,
		72847,
		72850,
		72871,
		72873,
		72886,
		72960,
		72966,
		72968,
		72969,
		72971,
		73014,
		73018,
		73018,
		73020,
		73021,
		73023,
		73031,
		73040,
		73049,
		73056,
		73061,
		73063,
		73064,
		73066,
		73102,
		73104,
		73105,
		73107,
		73112,
		73120,
		73129,
		73440,
		73462,
		73472,
		73488,
		73490,
		73530,
		73534,
		73538,
		73552,
		73561,
		73648,
		73648,
		73728,
		74649,
		74752,
		74862,
		74880,
		75075,
		77712,
		77808,
		77824,
		78933,
		82944,
		83526,
		92160,
		92728,
		92736,
		92766,
		92768,
		92777,
		92784,
		92862,
		92864,
		92873,
		92880,
		92909,
		92912,
		92916,
		92928,
		92982,
		92992,
		92995,
		93008,
		93017,
		93027,
		93047,
		93053,
		93071,
		93760,
		93823,
		93952,
		94026,
		94031,
		94087,
		94095,
		94111,
		94176,
		94177,
		94179,
		94180,
		94192,
		94193,
		94208,
		100343,
		100352,
		101589,
		101632,
		101640,
		110576,
		110579,
		110581,
		110587,
		110589,
		110590,
		110592,
		110882,
		110898,
		110898,
		110928,
		110930,
		110933,
		110933,
		110948,
		110951,
		110960,
		111355,
		113664,
		113770,
		113776,
		113788,
		113792,
		113800,
		113808,
		113817,
		113821,
		113822,
		113824,
		113827,
		118528,
		118573,
		118576,
		118598,
		119141,
		119145,
		119149,
		119170,
		119173,
		119179,
		119210,
		119213,
		119362,
		119364,
		119808,
		119892,
		119894,
		119964,
		119966,
		119967,
		119970,
		119970,
		119973,
		119974,
		119977,
		119980,
		119982,
		119993,
		119995,
		119995,
		119997,
		120003,
		120005,
		120069,
		120071,
		120074,
		120077,
		120084,
		120086,
		120092,
		120094,
		120121,
		120123,
		120126,
		120128,
		120132,
		120134,
		120134,
		120138,
		120144,
		120146,
		120485,
		120488,
		120512,
		120514,
		120538,
		120540,
		120570,
		120572,
		120596,
		120598,
		120628,
		120630,
		120654,
		120656,
		120686,
		120688,
		120712,
		120714,
		120744,
		120746,
		120770,
		120772,
		120779,
		120782,
		120831,
		121344,
		121398,
		121403,
		121452,
		121461,
		121461,
		121476,
		121476,
		121499,
		121503,
		121505,
		121519,
		122624,
		122654,
		122661,
		122666,
		122880,
		122886,
		122888,
		122904,
		122907,
		122913,
		122915,
		122916,
		122918,
		122922,
		122928,
		122989,
		123023,
		123023,
		123136,
		123180,
		123184,
		123197,
		123200,
		123209,
		123214,
		123214,
		123536,
		123566,
		123584,
		123641,
		124112,
		124153,
		124896,
		124902,
		124904,
		124907,
		124909,
		124910,
		124912,
		124926,
		124928,
		125124,
		125136,
		125142,
		125184,
		125259,
		125264,
		125273,
		126464,
		126467,
		126469,
		126495,
		126497,
		126498,
		126500,
		126500,
		126503,
		126503,
		126505,
		126514,
		126516,
		126519,
		126521,
		126521,
		126523,
		126523,
		126530,
		126530,
		126535,
		126535,
		126537,
		126537,
		126539,
		126539,
		126541,
		126543,
		126545,
		126546,
		126548,
		126548,
		126551,
		126551,
		126553,
		126553,
		126555,
		126555,
		126557,
		126557,
		126559,
		126559,
		126561,
		126562,
		126564,
		126564,
		126567,
		126570,
		126572,
		126578,
		126580,
		126583,
		126585,
		126588,
		126590,
		126590,
		126592,
		126601,
		126603,
		126619,
		126625,
		126627,
		126629,
		126633,
		126635,
		126651,
		130032,
		130041,
		131072,
		173791,
		173824,
		177977,
		177984,
		178205,
		178208,
		183969,
		183984,
		191456,
		194560,
		195101,
		196608,
		201546,
		201552,
		205743,
		917505,
		917505,
		917536,
		917631,
		917760,
		917999,
		662,
		0,
		65,
		90,
		97,
		122,
		170,
		170,
		181,
		181,
		186,
		186,
		192,
		214,
		216,
		246,
		248,
		705,
		710,
		721,
		736,
		740,
		748,
		748,
		750,
		750,
		880,
		884,
		886,
		887,
		890,
		893,
		895,
		895,
		902,
		902,
		904,
		906,
		908,
		908,
		910,
		929,
		931,
		1013,
		1015,
		1153,
		1162,
		1327,
		1329,
		1366,
		1369,
		1369,
		1376,
		1416,
		1488,
		1514,
		1519,
		1522,
		1568,
		1610,
		1646,
		1647,
		1649,
		1747,
		1749,
		1749,
		1765,
		1766,
		1774,
		1775,
		1786,
		1788,
		1791,
		1791,
		1808,
		1808,
		1810,
		1839,
		1869,
		1957,
		1969,
		1969,
		1994,
		2026,
		2036,
		2037,
		2042,
		2042,
		2048,
		2069,
		2074,
		2074,
		2084,
		2084,
		2088,
		2088,
		2112,
		2136,
		2144,
		2154,
		2160,
		2183,
		2185,
		2190,
		2208,
		2249,
		2308,
		2361,
		2365,
		2365,
		2384,
		2384,
		2392,
		2401,
		2417,
		2432,
		2437,
		2444,
		2447,
		2448,
		2451,
		2472,
		2474,
		2480,
		2482,
		2482,
		2486,
		2489,
		2493,
		2493,
		2510,
		2510,
		2524,
		2525,
		2527,
		2529,
		2544,
		2545,
		2556,
		2556,
		2565,
		2570,
		2575,
		2576,
		2579,
		2600,
		2602,
		2608,
		2610,
		2611,
		2613,
		2614,
		2616,
		2617,
		2649,
		2652,
		2654,
		2654,
		2674,
		2676,
		2693,
		2701,
		2703,
		2705,
		2707,
		2728,
		2730,
		2736,
		2738,
		2739,
		2741,
		2745,
		2749,
		2749,
		2768,
		2768,
		2784,
		2785,
		2809,
		2809,
		2821,
		2828,
		2831,
		2832,
		2835,
		2856,
		2858,
		2864,
		2866,
		2867,
		2869,
		2873,
		2877,
		2877,
		2908,
		2909,
		2911,
		2913,
		2929,
		2929,
		2947,
		2947,
		2949,
		2954,
		2958,
		2960,
		2962,
		2965,
		2969,
		2970,
		2972,
		2972,
		2974,
		2975,
		2979,
		2980,
		2984,
		2986,
		2990,
		3001,
		3024,
		3024,
		3077,
		3084,
		3086,
		3088,
		3090,
		3112,
		3114,
		3129,
		3133,
		3133,
		3160,
		3162,
		3165,
		3165,
		3168,
		3169,
		3200,
		3200,
		3205,
		3212,
		3214,
		3216,
		3218,
		3240,
		3242,
		3251,
		3253,
		3257,
		3261,
		3261,
		3293,
		3294,
		3296,
		3297,
		3313,
		3314,
		3332,
		3340,
		3342,
		3344,
		3346,
		3386,
		3389,
		3389,
		3406,
		3406,
		3412,
		3414,
		3423,
		3425,
		3450,
		3455,
		3461,
		3478,
		3482,
		3505,
		3507,
		3515,
		3517,
		3517,
		3520,
		3526,
		3585,
		3632,
		3634,
		3635,
		3648,
		3654,
		3713,
		3714,
		3716,
		3716,
		3718,
		3722,
		3724,
		3747,
		3749,
		3749,
		3751,
		3760,
		3762,
		3763,
		3773,
		3773,
		3776,
		3780,
		3782,
		3782,
		3804,
		3807,
		3840,
		3840,
		3904,
		3911,
		3913,
		3948,
		3976,
		3980,
		4096,
		4138,
		4159,
		4159,
		4176,
		4181,
		4186,
		4189,
		4193,
		4193,
		4197,
		4198,
		4206,
		4208,
		4213,
		4225,
		4238,
		4238,
		4256,
		4293,
		4295,
		4295,
		4301,
		4301,
		4304,
		4346,
		4348,
		4680,
		4682,
		4685,
		4688,
		4694,
		4696,
		4696,
		4698,
		4701,
		4704,
		4744,
		4746,
		4749,
		4752,
		4784,
		4786,
		4789,
		4792,
		4798,
		4800,
		4800,
		4802,
		4805,
		4808,
		4822,
		4824,
		4880,
		4882,
		4885,
		4888,
		4954,
		4992,
		5007,
		5024,
		5109,
		5112,
		5117,
		5121,
		5740,
		5743,
		5759,
		5761,
		5786,
		5792,
		5866,
		5870,
		5880,
		5888,
		5905,
		5919,
		5937,
		5952,
		5969,
		5984,
		5996,
		5998,
		6e3,
		6016,
		6067,
		6103,
		6103,
		6108,
		6108,
		6176,
		6264,
		6272,
		6276,
		6279,
		6312,
		6314,
		6314,
		6320,
		6389,
		6400,
		6430,
		6480,
		6509,
		6512,
		6516,
		6528,
		6571,
		6576,
		6601,
		6656,
		6678,
		6688,
		6740,
		6823,
		6823,
		6917,
		6963,
		6981,
		6988,
		7043,
		7072,
		7086,
		7087,
		7098,
		7141,
		7168,
		7203,
		7245,
		7247,
		7258,
		7293,
		7296,
		7304,
		7312,
		7354,
		7357,
		7359,
		7401,
		7404,
		7406,
		7411,
		7413,
		7414,
		7418,
		7418,
		7424,
		7615,
		7680,
		7957,
		7960,
		7965,
		7968,
		8005,
		8008,
		8013,
		8016,
		8023,
		8025,
		8025,
		8027,
		8027,
		8029,
		8029,
		8031,
		8061,
		8064,
		8116,
		8118,
		8124,
		8126,
		8126,
		8130,
		8132,
		8134,
		8140,
		8144,
		8147,
		8150,
		8155,
		8160,
		8172,
		8178,
		8180,
		8182,
		8188,
		8305,
		8305,
		8319,
		8319,
		8336,
		8348,
		8450,
		8450,
		8455,
		8455,
		8458,
		8467,
		8469,
		8469,
		8473,
		8477,
		8484,
		8484,
		8486,
		8486,
		8488,
		8488,
		8490,
		8493,
		8495,
		8505,
		8508,
		8511,
		8517,
		8521,
		8526,
		8526,
		8544,
		8584,
		11264,
		11492,
		11499,
		11502,
		11506,
		11507,
		11520,
		11557,
		11559,
		11559,
		11565,
		11565,
		11568,
		11623,
		11631,
		11631,
		11648,
		11670,
		11680,
		11686,
		11688,
		11694,
		11696,
		11702,
		11704,
		11710,
		11712,
		11718,
		11720,
		11726,
		11728,
		11734,
		11736,
		11742,
		11823,
		11823,
		12293,
		12295,
		12321,
		12329,
		12337,
		12341,
		12344,
		12348,
		12353,
		12438,
		12445,
		12447,
		12449,
		12538,
		12540,
		12543,
		12549,
		12591,
		12593,
		12686,
		12704,
		12735,
		12784,
		12799,
		13312,
		19903,
		19968,
		42124,
		42192,
		42237,
		42240,
		42508,
		42512,
		42527,
		42538,
		42539,
		42560,
		42606,
		42623,
		42653,
		42656,
		42735,
		42775,
		42783,
		42786,
		42888,
		42891,
		42954,
		42960,
		42961,
		42963,
		42963,
		42965,
		42969,
		42994,
		43009,
		43011,
		43013,
		43015,
		43018,
		43020,
		43042,
		43072,
		43123,
		43138,
		43187,
		43250,
		43255,
		43259,
		43259,
		43261,
		43262,
		43274,
		43301,
		43312,
		43334,
		43360,
		43388,
		43396,
		43442,
		43471,
		43471,
		43488,
		43492,
		43494,
		43503,
		43514,
		43518,
		43520,
		43560,
		43584,
		43586,
		43588,
		43595,
		43616,
		43638,
		43642,
		43642,
		43646,
		43695,
		43697,
		43697,
		43701,
		43702,
		43705,
		43709,
		43712,
		43712,
		43714,
		43714,
		43739,
		43741,
		43744,
		43754,
		43762,
		43764,
		43777,
		43782,
		43785,
		43790,
		43793,
		43798,
		43808,
		43814,
		43816,
		43822,
		43824,
		43866,
		43868,
		43881,
		43888,
		44002,
		44032,
		55203,
		55216,
		55238,
		55243,
		55291,
		63744,
		64109,
		64112,
		64217,
		64256,
		64262,
		64275,
		64279,
		64285,
		64285,
		64287,
		64296,
		64298,
		64310,
		64312,
		64316,
		64318,
		64318,
		64320,
		64321,
		64323,
		64324,
		64326,
		64433,
		64467,
		64829,
		64848,
		64911,
		64914,
		64967,
		65008,
		65019,
		65136,
		65140,
		65142,
		65276,
		65313,
		65338,
		65345,
		65370,
		65382,
		65470,
		65474,
		65479,
		65482,
		65487,
		65490,
		65495,
		65498,
		65500,
		65536,
		65547,
		65549,
		65574,
		65576,
		65594,
		65596,
		65597,
		65599,
		65613,
		65616,
		65629,
		65664,
		65786,
		65856,
		65908,
		66176,
		66204,
		66208,
		66256,
		66304,
		66335,
		66349,
		66378,
		66384,
		66421,
		66432,
		66461,
		66464,
		66499,
		66504,
		66511,
		66513,
		66517,
		66560,
		66717,
		66736,
		66771,
		66776,
		66811,
		66816,
		66855,
		66864,
		66915,
		66928,
		66938,
		66940,
		66954,
		66956,
		66962,
		66964,
		66965,
		66967,
		66977,
		66979,
		66993,
		66995,
		67001,
		67003,
		67004,
		67072,
		67382,
		67392,
		67413,
		67424,
		67431,
		67456,
		67461,
		67463,
		67504,
		67506,
		67514,
		67584,
		67589,
		67592,
		67592,
		67594,
		67637,
		67639,
		67640,
		67644,
		67644,
		67647,
		67669,
		67680,
		67702,
		67712,
		67742,
		67808,
		67826,
		67828,
		67829,
		67840,
		67861,
		67872,
		67897,
		67968,
		68023,
		68030,
		68031,
		68096,
		68096,
		68112,
		68115,
		68117,
		68119,
		68121,
		68149,
		68192,
		68220,
		68224,
		68252,
		68288,
		68295,
		68297,
		68324,
		68352,
		68405,
		68416,
		68437,
		68448,
		68466,
		68480,
		68497,
		68608,
		68680,
		68736,
		68786,
		68800,
		68850,
		68864,
		68899,
		69248,
		69289,
		69296,
		69297,
		69376,
		69404,
		69415,
		69415,
		69424,
		69445,
		69488,
		69505,
		69552,
		69572,
		69600,
		69622,
		69635,
		69687,
		69745,
		69746,
		69749,
		69749,
		69763,
		69807,
		69840,
		69864,
		69891,
		69926,
		69956,
		69956,
		69959,
		69959,
		69968,
		70002,
		70006,
		70006,
		70019,
		70066,
		70081,
		70084,
		70106,
		70106,
		70108,
		70108,
		70144,
		70161,
		70163,
		70187,
		70207,
		70208,
		70272,
		70278,
		70280,
		70280,
		70282,
		70285,
		70287,
		70301,
		70303,
		70312,
		70320,
		70366,
		70405,
		70412,
		70415,
		70416,
		70419,
		70440,
		70442,
		70448,
		70450,
		70451,
		70453,
		70457,
		70461,
		70461,
		70480,
		70480,
		70493,
		70497,
		70656,
		70708,
		70727,
		70730,
		70751,
		70753,
		70784,
		70831,
		70852,
		70853,
		70855,
		70855,
		71040,
		71086,
		71128,
		71131,
		71168,
		71215,
		71236,
		71236,
		71296,
		71338,
		71352,
		71352,
		71424,
		71450,
		71488,
		71494,
		71680,
		71723,
		71840,
		71903,
		71935,
		71942,
		71945,
		71945,
		71948,
		71955,
		71957,
		71958,
		71960,
		71983,
		71999,
		71999,
		72001,
		72001,
		72096,
		72103,
		72106,
		72144,
		72161,
		72161,
		72163,
		72163,
		72192,
		72192,
		72203,
		72242,
		72250,
		72250,
		72272,
		72272,
		72284,
		72329,
		72349,
		72349,
		72368,
		72440,
		72704,
		72712,
		72714,
		72750,
		72768,
		72768,
		72818,
		72847,
		72960,
		72966,
		72968,
		72969,
		72971,
		73008,
		73030,
		73030,
		73056,
		73061,
		73063,
		73064,
		73066,
		73097,
		73112,
		73112,
		73440,
		73458,
		73474,
		73474,
		73476,
		73488,
		73490,
		73523,
		73648,
		73648,
		73728,
		74649,
		74752,
		74862,
		74880,
		75075,
		77712,
		77808,
		77824,
		78895,
		78913,
		78918,
		82944,
		83526,
		92160,
		92728,
		92736,
		92766,
		92784,
		92862,
		92880,
		92909,
		92928,
		92975,
		92992,
		92995,
		93027,
		93047,
		93053,
		93071,
		93760,
		93823,
		93952,
		94026,
		94032,
		94032,
		94099,
		94111,
		94176,
		94177,
		94179,
		94179,
		94208,
		100343,
		100352,
		101589,
		101632,
		101640,
		110576,
		110579,
		110581,
		110587,
		110589,
		110590,
		110592,
		110882,
		110898,
		110898,
		110928,
		110930,
		110933,
		110933,
		110948,
		110951,
		110960,
		111355,
		113664,
		113770,
		113776,
		113788,
		113792,
		113800,
		113808,
		113817,
		119808,
		119892,
		119894,
		119964,
		119966,
		119967,
		119970,
		119970,
		119973,
		119974,
		119977,
		119980,
		119982,
		119993,
		119995,
		119995,
		119997,
		120003,
		120005,
		120069,
		120071,
		120074,
		120077,
		120084,
		120086,
		120092,
		120094,
		120121,
		120123,
		120126,
		120128,
		120132,
		120134,
		120134,
		120138,
		120144,
		120146,
		120485,
		120488,
		120512,
		120514,
		120538,
		120540,
		120570,
		120572,
		120596,
		120598,
		120628,
		120630,
		120654,
		120656,
		120686,
		120688,
		120712,
		120714,
		120744,
		120746,
		120770,
		120772,
		120779,
		122624,
		122654,
		122661,
		122666,
		122928,
		122989,
		123136,
		123180,
		123191,
		123197,
		123214,
		123214,
		123536,
		123565,
		123584,
		123627,
		124112,
		124139,
		124896,
		124902,
		124904,
		124907,
		124909,
		124910,
		124912,
		124926,
		124928,
		125124,
		125184,
		125251,
		125259,
		125259,
		126464,
		126467,
		126469,
		126495,
		126497,
		126498,
		126500,
		126500,
		126503,
		126503,
		126505,
		126514,
		126516,
		126519,
		126521,
		126521,
		126523,
		126523,
		126530,
		126530,
		126535,
		126535,
		126537,
		126537,
		126539,
		126539,
		126541,
		126543,
		126545,
		126546,
		126548,
		126548,
		126551,
		126551,
		126553,
		126553,
		126555,
		126555,
		126557,
		126557,
		126559,
		126559,
		126561,
		126562,
		126564,
		126564,
		126567,
		126570,
		126572,
		126578,
		126580,
		126583,
		126585,
		126588,
		126590,
		126590,
		126592,
		126601,
		126603,
		126619,
		126625,
		126627,
		126629,
		126633,
		126635,
		126651,
		131072,
		173791,
		173824,
		177977,
		177984,
		178205,
		178208,
		183969,
		183984,
		191456,
		194560,
		195101,
		196608,
		201546,
		201552,
		205743,
		47,
		0,
		1,
		1,
		0,
		0,
		0,
		0,
		3,
		1,
		0,
		0,
		0,
		0,
		5,
		1,
		0,
		0,
		0,
		0,
		7,
		1,
		0,
		0,
		0,
		0,
		9,
		1,
		0,
		0,
		0,
		0,
		15,
		1,
		0,
		0,
		0,
		1,
		17,
		1,
		0,
		0,
		0,
		3,
		20,
		1,
		0,
		0,
		0,
		5,
		22,
		1,
		0,
		0,
		0,
		7,
		24,
		1,
		0,
		0,
		0,
		9,
		26,
		1,
		0,
		0,
		0,
		11,
		35,
		1,
		0,
		0,
		0,
		13,
		37,
		1,
		0,
		0,
		0,
		15,
		39,
		1,
		0,
		0,
		0,
		17,
		18,
		5,
		47,
		0,
		0,
		18,
		19,
		5,
		47,
		0,
		0,
		19,
		2,
		1,
		0,
		0,
		0,
		20,
		21,
		5,
		47,
		0,
		0,
		21,
		4,
		1,
		0,
		0,
		0,
		22,
		23,
		5,
		42,
		0,
		0,
		23,
		6,
		1,
		0,
		0,
		0,
		24,
		25,
		5,
		33,
		0,
		0,
		25,
		8,
		1,
		0,
		0,
		0,
		26,
		30,
		3,
		13,
		6,
		0,
		27,
		29,
		3,
		11,
		5,
		0,
		28,
		27,
		1,
		0,
		0,
		0,
		29,
		32,
		1,
		0,
		0,
		0,
		30,
		28,
		1,
		0,
		0,
		0,
		30,
		31,
		1,
		0,
		0,
		0,
		31,
		33,
		1,
		0,
		0,
		0,
		32,
		30,
		1,
		0,
		0,
		0,
		33,
		34,
		6,
		4,
		0,
		0,
		34,
		10,
		1,
		0,
		0,
		0,
		35,
		36,
		7,
		0,
		0,
		0,
		36,
		12,
		1,
		0,
		0,
		0,
		37,
		38,
		7,
		1,
		0,
		0,
		38,
		14,
		1,
		0,
		0,
		0,
		39,
		43,
		5,
		39,
		0,
		0,
		40,
		42,
		9,
		0,
		0,
		0,
		41,
		40,
		1,
		0,
		0,
		0,
		42,
		45,
		1,
		0,
		0,
		0,
		43,
		44,
		1,
		0,
		0,
		0,
		43,
		41,
		1,
		0,
		0,
		0,
		44,
		46,
		1,
		0,
		0,
		0,
		45,
		43,
		1,
		0,
		0,
		0,
		46,
		47,
		5,
		39,
		0,
		0,
		47,
		16,
		1,
		0,
		0,
		0,
		3,
		0,
		30,
		43,
		1,
		1,
		4,
		0
	];
	static __ATN;
	static get _ATN() {
		if (!_XPathLexer.__ATN) _XPathLexer.__ATN = new ATNDeserializer().deserialize(_XPathLexer._serializedATN);
		return _XPathLexer.__ATN;
	}
	static vocabulary = new Vocabulary(_XPathLexer.literalNames, _XPathLexer.symbolicNames, []);
	get vocabulary() {
		return _XPathLexer.vocabulary;
	}
	static decisionsToDFA = _XPathLexer._ATN.decisionToState.map((ds, index) => {
		return new DFA(ds, index);
	});
};
var XPathLexerErrorListener = class extends BaseErrorListener {
	static {
		__name(this, "XPathLexerErrorListener");
	}
	syntaxError(_recognizer, _offendingSymbol, _line, _charPositionInLine, _msg, _e) {}
};
var XPathElement = class {
	static {
		__name(this, "XPathElement");
	}
	invert;
	nodeName;
	constructor(nodeName) {
		this.nodeName = nodeName;
		this.invert = false;
	}
	toString() {
		return "XPathElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathRuleAnywhereElement = class extends XPathElement {
	static {
		__name(this, "XPathRuleAnywhereElement");
	}
	ruleIndex;
	constructor(ruleName, ruleIndex) {
		super(ruleName);
		this.ruleIndex = ruleIndex;
	}
	evaluate(t) {
		return Trees.findAllRuleNodes(t, this.ruleIndex);
	}
	toString() {
		return "XPathRuleAnywhereElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathRuleElement = class extends XPathElement {
	static {
		__name(this, "XPathRuleElement");
	}
	ruleIndex;
	constructor(ruleName, ruleIndex) {
		super(ruleName);
		this.ruleIndex = ruleIndex;
	}
	evaluate(t) {
		const nodes = [];
		for (const c of Trees.getChildren(t)) if (c instanceof ParserRuleContext) {
			if (c.ruleIndex === this.ruleIndex && !this.invert || c.ruleIndex !== this.ruleIndex && this.invert) nodes.push(c);
		}
		return nodes;
	}
	toString() {
		return "XPathRuleElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathTokenAnywhereElement = class extends XPathElement {
	static {
		__name(this, "XPathTokenAnywhereElement");
	}
	tokenType;
	constructor(tokenName, tokenType) {
		super(tokenName);
		this.tokenType = tokenType;
	}
	evaluate(t) {
		return Trees.findAllTokenNodes(t, this.tokenType);
	}
	toString() {
		return "XPathTokenAnywhereElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathTokenElement = class extends XPathElement {
	static {
		__name(this, "XPathTokenElement");
	}
	tokenType;
	constructor(tokenName, tokenType) {
		super(tokenName);
		this.tokenType = tokenType;
	}
	evaluate(t) {
		const nodes = [];
		for (const c of Trees.getChildren(t)) if (c instanceof TerminalNode && c.symbol) {
			if (c.symbol.type === this.tokenType && !this.invert || c.symbol.type !== this.tokenType && this.invert) nodes.push(c);
		}
		return nodes;
	}
	toString() {
		return "XPathTokenElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathWildcardAnywhereElement = class extends XPathElement {
	static {
		__name(this, "XPathWildcardAnywhereElement");
	}
	constructor() {
		super(XPath.WILDCARD);
	}
	evaluate(t) {
		if (this.invert) return [];
		return Trees.descendants(t);
	}
	toString() {
		return "XPathWildcardAnywhereElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPathWildcardElement = class extends XPathElement {
	static {
		__name(this, "XPathWildcardElement");
	}
	constructor() {
		super(XPath.WILDCARD);
	}
	evaluate(t) {
		const kids = [];
		if (this.invert) return kids;
		for (const c of Trees.getChildren(t)) kids.push(c);
		return kids;
	}
	toString() {
		return "XPathWildcardElement[" + (this.invert ? "!" : "") + this.nodeName + "]";
	}
};
var XPath = class _XPath {
	static {
		__name(this, "XPath");
	}
	static WILDCARD = "*";
	static NOT = "!";
	path;
	elements;
	parser;
	constructor(parser, path) {
		this.parser = parser;
		this.path = path;
		this.elements = this.split(path);
	}
	static findAll(tree, xpath, parser) {
		return new _XPath(parser, xpath).evaluate(tree);
	}
	split(path) {
		const lexer = new XPathLexer(CharStream.fromString(path));
		lexer.recover = (e) => {
			throw e;
		};
		lexer.removeErrorListeners();
		lexer.addErrorListener(new XPathLexerErrorListener());
		const tokenStream = new CommonTokenStream(lexer);
		try {
			tokenStream.fill();
		} catch (e) {
			if (e instanceof LexerNoViableAltException) {
				const msg = "Invalid tokens or characters at index " + lexer.column + " in path '" + path + "' -- " + e.message;
				throw new RangeError(msg);
			}
			throw e;
		}
		const tokens = tokenStream.getTokens();
		const elements = [];
		const n2 = tokens.length;
		let i = 0;
		loop: while (i < n2) {
			const el = tokens[i];
			let next;
			switch (el.type) {
				case XPathLexer.ROOT:
				case XPathLexer.ANYWHERE:
					const anywhere = el.type === XPathLexer.ANYWHERE;
					i++;
					next = tokens[i];
					const invert = next.type === XPathLexer.BANG;
					if (invert) {
						i++;
						next = tokens[i];
					}
					const pathElement = this.getXPathElement(next, anywhere);
					pathElement.invert = invert;
					elements.push(pathElement);
					i++;
					break;
				case XPathLexer.TOKEN_REF:
				case XPathLexer.RULE_REF:
				case XPathLexer.WILDCARD:
					elements.push(this.getXPathElement(el, false));
					++i;
					break;
				case Token.EOF: break loop;
				default: throw new Error("Unknown path element " + el);
			}
		}
		return elements;
	}
	evaluate(t) {
		const dummyRoot = new ParserRuleContext(null);
		dummyRoot.addChild(t);
		let work = /* @__PURE__ */ new Set([dummyRoot]);
		let i = 0;
		while (i < this.elements.length) {
			const next = /* @__PURE__ */ new Set();
			for (const node of work) if (node.getChildCount() > 0) this.elements[i].evaluate(node).forEach((tree) => {
				next.add(tree);
			}, next);
			i++;
			work = next;
		}
		return work;
	}
	getXPathElement(wordToken, anywhere) {
		if (wordToken.type === Token.EOF) throw new Error("Missing path element at end of path");
		const word = wordToken.text;
		if (word == null) throw new Error("Expected wordToken to have text content.");
		const ttype = this.parser.getTokenType(word);
		const ruleIndex = this.parser.getRuleIndex(word);
		switch (wordToken.type) {
			case XPathLexer.WILDCARD: return anywhere ? new XPathWildcardAnywhereElement() : new XPathWildcardElement();
			case XPathLexer.TOKEN_REF:
			case XPathLexer.STRING:
				if (ttype === Token.INVALID_TYPE) throw new Error(word + " at index " + wordToken.start + " isn't a valid token name");
				return anywhere ? new XPathTokenAnywhereElement(word, ttype) : new XPathTokenElement(word, ttype);
			default:
				if (ruleIndex === -1) throw new Error(word + " at index " + wordToken.start + " isn't a valid rule name");
				return anywhere ? new XPathRuleAnywhereElement(word, ruleIndex) : new XPathRuleElement(word, ruleIndex);
		}
	}
};
var Chunk = class {
	static {
		__name(this, "Chunk");
	}
};
var ParseTreeMatch = class {
	static {
		__name(this, "ParseTreeMatch");
	}
	tree;
	pattern;
	labels;
	mismatchedNode;
	constructor(tree, pattern, labels, mismatchedNode) {
		this.tree = tree;
		this.pattern = pattern;
		this.labels = labels;
		this.mismatchedNode = mismatchedNode;
	}
	get(label) {
		const parseTrees = this.labels.get(label);
		if (!parseTrees || parseTrees.length === 0) return null;
		return parseTrees[parseTrees.length - 1];
	}
	getAll(label) {
		return this.labels.get(label) ?? [];
	}
	getLabels() {
		return this.labels;
	}
	getMismatchedNode() {
		return this.mismatchedNode;
	}
	succeeded() {
		return !this.mismatchedNode;
	}
	getPattern() {
		return this.pattern;
	}
	getTree() {
		return this.tree;
	}
	toString() {
		return `Match ${this.succeeded() ? "succeeded" : "failed"}; found ${this.getLabels().size} labels`;
	}
};
var ParseTreePattern = class {
	static {
		__name(this, "ParseTreePattern");
	}
	patternRuleIndex;
	pattern;
	patternTree;
	matcher;
	constructor(matcher, pattern, patternRuleIndex, patternTree) {
		this.matcher = matcher;
		this.patternRuleIndex = patternRuleIndex;
		this.pattern = pattern;
		this.patternTree = patternTree;
	}
	match(tree) {
		return this.matcher.match(tree, this);
	}
	matches(tree) {
		return this.matcher.match(tree, this).succeeded();
	}
	findAll(tree, xpath) {
		const subtrees = XPath.findAll(tree, xpath, this.matcher.getParser());
		const matches = new Array();
		for (const t of subtrees) {
			const match = this.match(t);
			if (match.succeeded()) matches.push(match);
		}
		return matches;
	}
	getMatcher() {
		return this.matcher;
	}
	getPattern() {
		return this.pattern;
	}
	getPatternRuleIndex() {
		return this.patternRuleIndex;
	}
	getPatternTree() {
		return this.patternTree;
	}
};
var InputMismatchException = class extends RecognitionException {
	static {
		__name(this, "InputMismatchException");
	}
	constructor(recognizer) {
		super({
			message: "",
			recognizer,
			input: recognizer.inputStream,
			ctx: recognizer.context
		});
		this.offendingToken = recognizer.getCurrentToken();
	}
};
var FailedPredicateException = class extends RecognitionException {
	static {
		__name(this, "FailedPredicateException");
	}
	ruleIndex = 0;
	predicateIndex = 0;
	predicate;
	constructor(recognizer, predicate, message = null) {
		super({
			message: formatMessage(predicate ?? "no predicate", message ?? null),
			recognizer,
			input: recognizer.inputStream,
			ctx: recognizer.context
		});
		const trans = recognizer.atn.states[recognizer.state].transitions[0];
		if (trans instanceof PredicateTransition) {
			this.ruleIndex = trans.ruleIndex;
			this.predicateIndex = trans.predIndex;
		} else {
			this.ruleIndex = 0;
			this.predicateIndex = 0;
		}
		this.predicate = predicate;
		this.offendingToken = recognizer.getCurrentToken();
	}
};
var formatMessage = /* @__PURE__ */ __name((predicate, message) => {
	if (message !== null) return message;
	return "failed predicate: {" + predicate + "}?";
}, "formatMessage");
var DefaultErrorStrategy = class {
	static {
		__name(this, "DefaultErrorStrategy");
	}
	errorRecoveryMode = false;
	lastErrorIndex = -1;
	lastErrorStates = new IntervalSet();
	nextTokensContext = null;
	nextTokenState = 0;
	reset(recognizer) {
		this.endErrorCondition(recognizer);
	}
	beginErrorCondition(_recognizer) {
		this.errorRecoveryMode = true;
	}
	inErrorRecoveryMode(_recognizer) {
		return this.errorRecoveryMode;
	}
	endErrorCondition(_recognizer) {
		this.errorRecoveryMode = false;
		this.lastErrorStates = new IntervalSet();
		this.lastErrorIndex = -1;
	}
	reportMatch(recognizer) {
		this.endErrorCondition(recognizer);
	}
	reportError(recognizer, e) {
		if (this.inErrorRecoveryMode(recognizer)) return;
		this.beginErrorCondition(recognizer);
		if (e instanceof NoViableAltException) this.reportNoViableAlternative(recognizer, e);
		else if (e instanceof InputMismatchException) this.reportInputMismatch(recognizer, e);
		else if (e instanceof FailedPredicateException) this.reportFailedPredicate(recognizer, e);
		else recognizer.notifyErrorListeners(e.message, e.offendingToken, e);
	}
	recover(recognizer, _e) {
		if (this.lastErrorIndex === recognizer.inputStream?.index && this.lastErrorStates.contains(recognizer.state)) recognizer.consume();
		this.lastErrorIndex = recognizer.inputStream?.index ?? 0;
		this.lastErrorStates.addOne(recognizer.state);
		const followSet = this.getErrorRecoverySet(recognizer);
		this.consumeUntil(recognizer, followSet);
	}
	sync(recognizer) {
		if (this.inErrorRecoveryMode(recognizer)) return;
		const s = recognizer.atn.states[recognizer.state];
		const la = recognizer.tokenStream.LA(1);
		const nextTokens = recognizer.atn.nextTokens(s);
		if (nextTokens.contains(la)) {
			this.nextTokensContext = null;
			this.nextTokenState = ATNState.INVALID_STATE_NUMBER;
			return;
		}
		if (nextTokens.contains(Token.EPSILON)) {
			if (this.nextTokensContext === null) {
				this.nextTokensContext = recognizer.context;
				this.nextTokenState = recognizer.state;
			}
			return;
		}
		switch (s.constructor.stateType) {
			case ATNState.BLOCK_START:
			case ATNState.STAR_BLOCK_START:
			case ATNState.PLUS_BLOCK_START:
			case ATNState.STAR_LOOP_ENTRY:
				if (this.singleTokenDeletion(recognizer) !== null) return;
				throw new InputMismatchException(recognizer);
			case ATNState.PLUS_LOOP_BACK:
			case ATNState.STAR_LOOP_BACK: {
				this.reportUnwantedToken(recognizer);
				const expecting = new IntervalSet();
				expecting.addSet(recognizer.getExpectedTokens());
				const whatFollowsLoopIterationOrRule = expecting.addSet(this.getErrorRecoverySet(recognizer));
				this.consumeUntil(recognizer, whatFollowsLoopIterationOrRule);
				break;
			}
		}
	}
	reportNoViableAlternative(recognizer, e) {
		if (e.message.length > 0) {
			recognizer.notifyErrorListeners(e.message, e.offendingToken, e);
			return;
		}
		const tokens = recognizer.tokenStream;
		let input;
		if (tokens !== null && e.startToken) {
			if (e.startToken.type === Token.EOF) input = "<EOF>";
			else input = tokens.getTextFromRange(e.startToken, e.offendingToken);
		} else input = "<unknown input>";
		const msg = "no viable alternative at input " + this.escapeWSAndQuote(input);
		recognizer.notifyErrorListeners(msg, e.offendingToken, e);
	}
	reportInputMismatch(recognizer, e) {
		if (e.message.length > 0) {
			recognizer.notifyErrorListeners(e.message, e.offendingToken, e);
			return;
		}
		const msg = "mismatched input " + this.getTokenErrorDisplay(e.offendingToken) + " expecting " + e.getExpectedTokens().toStringWithVocabulary(recognizer.vocabulary);
		recognizer.notifyErrorListeners(msg, e.offendingToken, e);
	}
	reportFailedPredicate(recognizer, e) {
		const msg = "rule " + recognizer.ruleNames[recognizer.context.ruleIndex] + " " + e.message;
		recognizer.notifyErrorListeners(msg, e.offendingToken, e);
	}
	reportUnwantedToken(recognizer) {
		if (this.inErrorRecoveryMode(recognizer)) return;
		this.beginErrorCondition(recognizer);
		const t = recognizer.getCurrentToken();
		const tokenName = this.getTokenErrorDisplay(t);
		const expecting = this.getExpectedTokens(recognizer);
		const msg = "extraneous input " + tokenName + " expecting " + expecting.toStringWithVocabulary(recognizer.vocabulary);
		recognizer.notifyErrorListeners(msg, t, null);
	}
	reportMissingToken(recognizer) {
		if (this.inErrorRecoveryMode(recognizer)) return;
		this.beginErrorCondition(recognizer);
		const t = recognizer.getCurrentToken();
		const msg = "missing " + this.getExpectedTokens(recognizer).toStringWithVocabulary(recognizer.vocabulary) + " at " + this.getTokenErrorDisplay(t);
		recognizer.notifyErrorListeners(msg, t, null);
	}
	recoverInline(recognizer) {
		const matchedSymbol = this.singleTokenDeletion(recognizer);
		if (matchedSymbol) {
			recognizer.consume();
			return matchedSymbol;
		}
		if (this.singleTokenInsertion(recognizer)) return this.getMissingSymbol(recognizer);
		throw new InputMismatchException(recognizer);
	}
	singleTokenInsertion(recognizer) {
		const currentSymbolType = recognizer.tokenStream?.LA(1) ?? -1;
		const atn = recognizer.atn;
		const next = atn.states[recognizer.state].transitions[0].target;
		if (atn.nextTokens(next, recognizer.context ?? void 0).contains(currentSymbolType)) {
			this.reportMissingToken(recognizer);
			return true;
		}
		return false;
	}
	singleTokenDeletion(recognizer) {
		const nextTokenType = recognizer.tokenStream?.LA(2) ?? -1;
		if (this.getExpectedTokens(recognizer).contains(nextTokenType)) {
			this.reportUnwantedToken(recognizer);
			recognizer.consume();
			const matchedSymbol = recognizer.getCurrentToken();
			this.reportMatch(recognizer);
			return matchedSymbol;
		}
		return null;
	}
	getMissingSymbol(recognizer) {
		const currentSymbol = recognizer.getCurrentToken();
		const expecting = this.getExpectedTokens(recognizer);
		let expectedTokenType = Token.INVALID_TYPE;
		if (expecting.length !== 0) expectedTokenType = expecting.minElement;
		let tokenText;
		if (expectedTokenType === Token.EOF) tokenText = "<missing EOF>";
		else tokenText = "<missing " + recognizer.vocabulary.getDisplayName(expectedTokenType) + ">";
		let current = currentSymbol;
		const lookBack = recognizer.tokenStream?.LT(-1);
		if (current.type === Token.EOF && lookBack !== null) current = lookBack;
		return recognizer.getTokenFactory().create(current.source, expectedTokenType, tokenText, Token.DEFAULT_CHANNEL, -1, -1, current.line, current.column);
	}
	getExpectedTokens(recognizer) {
		return recognizer.getExpectedTokens();
	}
	getTokenErrorDisplay(t) {
		if (t === null) return "<no token>";
		let s = t.text;
		if (!s) {
			if (t.type === Token.EOF) s = "<EOF>";
			else s = "<" + t.type + ">";
		}
		return this.escapeWSAndQuote(s);
	}
	escapeWSAndQuote(s) {
		s = s.replace(/\n/g, "\\n");
		s = s.replace(/\r/g, "\\r");
		s = s.replace(/\t/g, "\\t");
		return "'" + s + "'";
	}
	getErrorRecoverySet(recognizer) {
		const atn = recognizer.atn;
		let ctx = recognizer.context;
		const recoverSet = new IntervalSet();
		while (ctx !== null && ctx.invokingState >= 0) {
			const rt = atn.states[ctx.invokingState].transitions[0];
			const follow = atn.nextTokens(rt.followState);
			recoverSet.addSet(follow);
			ctx = ctx.parent;
		}
		recoverSet.removeOne(Token.EPSILON);
		return recoverSet;
	}
	consumeUntil(recognizer, set) {
		let ttype = recognizer.tokenStream?.LA(1) ?? -1;
		while (ttype !== Token.EOF && !set.contains(ttype)) {
			recognizer.consume();
			ttype = recognizer.tokenStream?.LA(1) ?? -1;
		}
	}
};
var BailErrorStrategy = class extends DefaultErrorStrategy {
	static {
		__name(this, "BailErrorStrategy");
	}
	recover(recognizer, e) {
		throw new ParseCancellationException(e);
	}
	recoverInline(recognizer) {
		throw new ParseCancellationException(new InputMismatchException(recognizer));
	}
	sync(_recognizer) {}
};
var ListTokenSource = class {
	static {
		__name(this, "ListTokenSource");
	}
	sourceName;
	tokenFactory = CommonTokenFactory.DEFAULT;
	tokens = [];
	i = 0;
	eofToken = null;
	constructor(tokens, sourceName) {
		this.tokens = tokens;
		this.sourceName = sourceName ?? "";
	}
	get column() {
		if (this.i < this.tokens.length) return this.tokens[this.i].column;
		if (this.eofToken !== null) return this.eofToken.column;
		if (this.tokens.length > 0) {
			const lastToken = this.tokens[this.tokens.length - 1];
			const tokenText = lastToken.text;
			if (tokenText) {
				const lastNewLine = tokenText.lastIndexOf("\n");
				if (lastNewLine >= 0) return tokenText.length - lastNewLine - 1;
			}
			return lastToken.column + lastToken.stop - lastToken.start + 1;
		}
		return 0;
	}
	nextToken() {
		if (this.i >= this.tokens.length) {
			if (this.eofToken === null) {
				let start = -1;
				if (this.tokens.length > 0) {
					const previousStop = this.tokens[this.tokens.length - 1].stop;
					if (previousStop !== -1) start = previousStop + 1;
				}
				const stop = Math.max(-1, start - 1);
				this.eofToken = this.tokenFactory.create([this, this.inputStream], Token.EOF, "EOF", Token.DEFAULT_CHANNEL, start, stop, this.line, this.column);
			}
			return this.eofToken;
		}
		const t = this.tokens[this.i];
		if (this.i === this.tokens.length - 1 && t.type === Token.EOF) this.eofToken = t;
		this.i++;
		return t;
	}
	get line() {
		if (this.i < this.tokens.length) return this.tokens[this.i].line;
		if (this.eofToken !== null) return this.eofToken.line;
		if (this.tokens.length > 0) {
			const lastToken = this.tokens[this.tokens.length - 1];
			let line = lastToken.line;
			const tokenText = lastToken.text;
			if (tokenText) {
				for (const char of tokenText) if (char === "\n") line++;
			}
			return line;
		}
		return 1;
	}
	get inputStream() {
		if (this.i < this.tokens.length) return this.tokens[this.i].inputStream;
		if (this.eofToken !== null) return this.eofToken.inputStream;
		if (this.tokens.length > 0) return this.tokens[this.tokens.length - 1].inputStream;
		return null;
	}
	getSourceName() {
		if (this.sourceName !== null) return this.sourceName;
		const inputStream = this.inputStream;
		if (inputStream !== null) return inputStream.getSourceName();
		return "List";
	}
};
var InterpreterRuleContext = class extends ParserRuleContext {
	static {
		__name(this, "InterpreterRuleContext");
	}
	#ruleIndex;
	constructor(ruleIndex, parent, invokingStateNumber) {
		super(parent, invokingStateNumber);
		this.#ruleIndex = ruleIndex;
	}
	get ruleIndex() {
		return this.#ruleIndex;
	}
};
var TraceListener = class {
	static {
		__name(this, "TraceListener");
	}
	parser;
	constructor(parser) {
		this.parser = parser;
	}
	enterEveryRule(ctx) {
		console.log("enter   " + this.parser.ruleNames[ctx.ruleIndex] + ", LT(1)=" + this.parser.inputStream?.LT(1)?.text);
	}
	visitTerminal(node) {
		console.log("consume " + node.getSymbol() + " rule " + this.parser.ruleNames[this.parser.context.ruleIndex]);
	}
	exitEveryRule(ctx) {
		console.log("exit    " + this.parser.ruleNames[ctx.ruleIndex] + ", LT(1)=" + this.parser.inputStream?.LT(1)?.text);
	}
	visitErrorNode(_node) {}
};
var Parser = class extends Recognizer {
	static {
		__name(this, "Parser");
	}
	printer = null;
	buildParseTrees = true;
	errorHandler = new DefaultErrorStrategy();
	context = null;
	precedenceStack = [];
	parseListeners = null;
	syntaxErrors = 0;
	matchedEOF = false;
	tracer = null;
	bypassAltsAtnCache = null;
	#inputStream;
	constructor(input) {
		super();
		this.precedenceStack.push(0);
		this.syntaxErrors = 0;
		this.#inputStream = input;
	}
	reset(rewindInputStream = true) {
		if (rewindInputStream) this.inputStream.seek(0);
		this.errorHandler.reset(this);
		this.context = null;
		this.syntaxErrors = 0;
		this.matchedEOF = false;
		this.setTrace(false);
		this.precedenceStack = [];
		this.precedenceStack.push(0);
		if (this.interpreter) this.interpreter.reset();
	}
	match(ttype) {
		let t = this.getCurrentToken();
		if (t.type === ttype) {
			if (ttype === Token.EOF) this.matchedEOF = true;
			this.errorHandler.reportMatch(this);
			this.consume();
		} else {
			t = this.errorHandler.recoverInline(this);
			if (this.buildParseTrees && t.tokenIndex === -1) this.context.addErrorNode(this.createErrorNode(this.context, t));
		}
		return t;
	}
	matchWildcard() {
		let t = this.getCurrentToken();
		if (t.type > 0) {
			this.errorHandler.reportMatch(this);
			this.consume();
		} else {
			t = this.errorHandler.recoverInline(this);
			if (this.buildParseTrees && t.tokenIndex === -1) this.context.addErrorNode(this.createErrorNode(this.context, t));
		}
		return t;
	}
	getParseListeners() {
		return this.parseListeners ?? [];
	}
	addParseListener(listener) {
		if (listener === null) throw new Error("listener");
		if (this.parseListeners === null) this.parseListeners = [];
		this.parseListeners.push(listener);
	}
	removeParseListener(listener) {
		if (this.parseListeners !== null && listener !== null) {
			const idx = this.parseListeners.indexOf(listener);
			if (idx >= 0) this.parseListeners.splice(idx, 1);
			if (this.parseListeners.length === 0) this.parseListeners = null;
		}
	}
	removeParseListeners() {
		this.parseListeners = null;
	}
	triggerEnterRuleEvent() {
		if (this.parseListeners !== null) {
			const ctx = this.context;
			this.parseListeners.forEach((listener) => {
				listener.enterEveryRule(ctx);
				ctx.enterRule(listener);
			});
		}
	}
	triggerExitRuleEvent() {
		if (this.parseListeners !== null) {
			const ctx = this.context;
			this.parseListeners.slice(0).reverse().forEach((listener) => {
				ctx.exitRule(listener);
				listener.exitEveryRule(ctx);
			});
		}
	}
	getTokenFactory() {
		return this.inputStream.tokenSource.tokenFactory;
	}
	setTokenFactory(factory) {
		this.inputStream.tokenSource.tokenFactory = factory;
	}
	compileParseTreePattern(pattern, patternRuleIndex, lexer) {
		if (!lexer) {
			if (this.tokenStream !== null) {
				const tokenSource = this.tokenStream.tokenSource;
				if (tokenSource instanceof Lexer) lexer = tokenSource;
			}
		}
		if (!lexer) throw new Error("Parser can't discover a lexer to use");
		return new ParseTreePatternMatcher(lexer, this).compile(pattern, patternRuleIndex);
	}
	getATNWithBypassAlts() {
		const serializedAtn = this.serializedATN;
		if (serializedAtn === null) throw new Error("The current parser does not support an ATN with bypass alternatives.");
		if (this.bypassAltsAtnCache !== null) return this.bypassAltsAtnCache;
		const deserializationOptions = {
			readOnly: false,
			verifyATN: true,
			generateRuleBypassTransitions: true
		};
		this.bypassAltsAtnCache = new ATNDeserializer(deserializationOptions).deserialize(serializedAtn);
		return this.bypassAltsAtnCache;
	}
	get numberOfSyntaxErrors() {
		return this.syntaxErrors;
	}
	get inputStream() {
		return this.#inputStream;
	}
	set inputStream(input) {
		this.tokenStream = input;
	}
	get tokenStream() {
		return this.#inputStream;
	}
	set tokenStream(input) {
		this.reset(false);
		this.#inputStream = input;
	}
	getCurrentToken() {
		return this.inputStream.LT(1);
	}
	notifyErrorListeners(msg, offendingToken, err) {
		offendingToken = offendingToken ?? null;
		err = err ?? null;
		if (offendingToken === null) offendingToken = this.getCurrentToken();
		this.syntaxErrors += 1;
		const line = offendingToken.line;
		const column = offendingToken.column;
		this.errorListenerDispatch.syntaxError(this, offendingToken, line, column, msg, err);
	}
	consume() {
		const o = this.getCurrentToken();
		if (o.type !== Token.EOF) this.tokenStream.consume();
		const hasListener = this.parseListeners !== null && this.parseListeners.length > 0;
		if (this.buildParseTrees || hasListener) {
			let node;
			if (this.errorHandler.inErrorRecoveryMode(this)) node = this.context.addErrorNode(this.createErrorNode(this.context, o));
			else node = this.context.addTokenNode(o);
			if (hasListener) this.parseListeners.forEach((listener) => {
				if (node instanceof ErrorNode) listener.visitErrorNode(node);
				else listener.visitTerminal(node);
			});
		}
		return o;
	}
	addContextToParseTree() {
		if (this.context?.parent) this.context.parent.addChild(this.context);
	}
	enterRule(localctx, state, _ruleIndex) {
		this.state = state;
		this.context = localctx;
		this.context.start = this.inputStream.LT(1);
		if (this.buildParseTrees) this.addContextToParseTree();
		this.triggerEnterRuleEvent();
	}
	exitRule() {
		if (this.matchedEOF) this.context.stop = this.inputStream.LT(1);
		else this.context.stop = this.inputStream.LT(-1);
		this.triggerExitRuleEvent();
		this.state = this.context.invokingState;
		this.context = this.context.parent;
	}
	enterOuterAlt(localctx, altNum) {
		localctx.setAltNumber(altNum);
		if (this.buildParseTrees && this.context !== localctx) {
			if (this.context?.parent) {
				this.context.parent.removeLastChild();
				this.context.parent.addChild(localctx);
			}
		}
		this.context = localctx;
	}
	getPrecedence() {
		if (this.precedenceStack.length === 0) return -1;
		return this.precedenceStack[this.precedenceStack.length - 1];
	}
	enterRecursionRule(localctx, state, ruleIndex, precedence) {
		this.state = state;
		this.precedenceStack.push(precedence);
		this.context = localctx;
		this.context.start = this.inputStream.LT(1);
		this.triggerEnterRuleEvent();
	}
	pushNewRecursionContext(localctx, state, _ruleIndex) {
		const previous = this.context;
		previous.parent = localctx;
		previous.invokingState = state;
		previous.stop = this.inputStream.LT(-1);
		this.context = localctx;
		this.context.start = previous.start;
		if (this.buildParseTrees) this.context.addChild(previous);
		this.triggerEnterRuleEvent();
	}
	unrollRecursionContexts(parent) {
		this.precedenceStack.pop();
		this.context.stop = this.inputStream.LT(-1);
		const retCtx = this.context;
		const parseListeners = this.getParseListeners();
		if (parseListeners !== null && parseListeners.length > 0) while (this.context !== parent) {
			this.triggerExitRuleEvent();
			this.context = this.context.parent;
		}
		else this.context = parent;
		retCtx.parent = parent;
		if (this.buildParseTrees && parent !== null) parent.addChild(retCtx);
	}
	getInvokingContext(ruleIndex) {
		let ctx = this.context;
		while (ctx !== null) {
			if (ctx.ruleIndex === ruleIndex) return ctx;
			ctx = ctx.parent;
		}
		return null;
	}
	precpred(_localctx, precedence) {
		return precedence >= this.precedenceStack[this.precedenceStack.length - 1];
	}
	isExpectedToken(symbol) {
		const atn = this.interpreter.atn;
		let ctx = this.context;
		const s = atn.states[this.state];
		let following = atn.nextTokens(s);
		if (following.contains(symbol)) return true;
		if (!following.contains(Token.EPSILON)) return false;
		while (ctx !== null && ctx.invokingState >= 0 && following.contains(Token.EPSILON)) {
			const rt = atn.states[ctx.invokingState].transitions[0];
			following = atn.nextTokens(rt.followState);
			if (following.contains(symbol)) return true;
			ctx = ctx.parent;
		}
		if (following.contains(Token.EPSILON) && symbol === Token.EOF) return true;
		else return false;
	}
	getExpectedTokens() {
		return this.interpreter.atn.getExpectedTokens(this.state, this.context);
	}
	getExpectedTokensWithinCurrentRule() {
		const atn = this.interpreter.atn;
		const s = atn.states[this.state];
		return atn.nextTokens(s);
	}
	getRuleIndex(ruleName) {
		return this.getRuleIndexMap().get(ruleName) ?? -1;
	}
	getRuleInvocationStack(p) {
		p = p ?? null;
		if (p === null) p = this.context;
		const stack = [];
		while (p !== null) {
			const ruleIndex = p.ruleIndex;
			if (ruleIndex < 0) stack.push("n/a");
			else stack.push(this.ruleNames[ruleIndex]);
			p = p.parent;
		}
		return stack;
	}
	getDFAStrings() {
		return this.interpreter.decisionToDFA.toString();
	}
	dumpDFA() {
		let seenOne = false;
		for (const dfa of this.interpreter.decisionToDFA) if (dfa.length > 0) {
			if (seenOne) console.log();
			if (this.printer) {
				this.printer.println("Decision " + dfa.decision + ":");
				this.printer.print(dfa.toString(this.vocabulary));
			}
			seenOne = true;
		}
	}
	getSourceName() {
		return this.inputStream.getSourceName();
	}
	getParseInfo() {
		const interp = this.interpreter;
		if (interp instanceof ProfilingATNSimulator) return new ParseInfo(interp);
	}
	setProfile(profile) {
		const interp = this.interpreter;
		const saveMode = interp.predictionMode;
		if (profile) {
			if (!(interp instanceof ProfilingATNSimulator)) this.interpreter = new ProfilingATNSimulator(this);
		} else if (interp instanceof ProfilingATNSimulator) {
			const sharedContextCache = interp.sharedContextCache;
			if (sharedContextCache) {
				const sim = new ParserATNSimulator(this, this.atn, interp.decisionToDFA, sharedContextCache);
				this.interpreter = sim;
			}
		}
		this.interpreter.predictionMode = saveMode;
	}
	setTrace(trace) {
		if (!trace) {
			this.removeParseListener(this.tracer);
			this.tracer = null;
		} else {
			if (this.tracer !== null) this.removeParseListener(this.tracer);
			this.tracer = new TraceListener(this);
			this.addParseListener(this.tracer);
		}
	}
	createTerminalNode(parent, t) {
		return new TerminalNode(t);
	}
	createErrorNode(parent, t) {
		return new ErrorNode(t);
	}
};
var ParserInterpreter = class extends Parser {
	static {
		__name(this, "ParserInterpreter");
	}
	rootContext;
	overrideDecisionRoot = null;
	parentContextStack = [];
	overrideDecisionAlt = -1;
	overrideDecisionReached = false;
	decisionToDFA;
	sharedContextCache = new PredictionContextCache();
	pushRecursionContextStates;
	#overrideDecision = -1;
	#overrideDecisionInputIndex = -1;
	#grammarFileName;
	#atn;
	#ruleNames;
	#vocabulary;
	constructor(grammarFileName, vocabulary, ruleNames, atn, input) {
		super(input);
		this.#grammarFileName = grammarFileName;
		this.#atn = atn;
		this.#ruleNames = ruleNames.slice(0);
		this.#vocabulary = vocabulary;
		this.pushRecursionContextStates = new BitSet();
		for (const state of atn.states) if (state instanceof StarLoopEntryState && state.precedenceRuleDecision) this.pushRecursionContextStates.set(state.stateNumber);
		this.decisionToDFA = atn.decisionToState.map((ds, i) => {
			return new DFA(ds, i);
		});
		this.interpreter = new ParserATNSimulator(this, atn, this.decisionToDFA, this.sharedContextCache);
	}
	reset() {
		super.reset();
		this.overrideDecisionReached = false;
		this.overrideDecisionRoot = null;
	}
	get atn() {
		return this.#atn;
	}
	get vocabulary() {
		return this.#vocabulary;
	}
	get ruleNames() {
		return this.#ruleNames;
	}
	get grammarFileName() {
		return this.#grammarFileName;
	}
	get atnState() {
		return this.#atn.states[this.state];
	}
	parse(startRuleIndex) {
		const startRuleStartState = this.#atn.ruleToStartState[startRuleIndex];
		this.rootContext = this.createInterpreterRuleContext(null, ATNState.INVALID_STATE_NUMBER, startRuleIndex);
		if (startRuleStartState.isLeftRecursiveRule) this.enterRecursionRule(this.rootContext, startRuleStartState.stateNumber, startRuleIndex, 0);
		else this.enterRule(this.rootContext, startRuleStartState.stateNumber, startRuleIndex);
		while (true) {
			const p = this.atnState;
			switch (p.constructor.stateType) {
				case ATNState.RULE_STOP:
					if (this.context?.isEmpty()) {
						if (startRuleStartState.isLeftRecursiveRule) {
							const result = this.context;
							const parentContext = this.parentContextStack.pop();
							this.unrollRecursionContexts(parentContext[0]);
							return result;
						} else {
							this.exitRule();
							return this.rootContext;
						}
					}
					this.visitRuleStopState(p);
					break;
				default: try {
					this.visitState(p);
				} catch (e) {
					if (e instanceof RecognitionException) {
						this.state = this.#atn.ruleToStopState[p.ruleIndex].stateNumber;
						this.errorHandler.reportError(this, e);
						this.recover(e);
					} else throw e;
				}
			}
		}
	}
	addDecisionOverride(decision, tokenIndex, forcedAlt) {
		this.#overrideDecision = decision;
		this.#overrideDecisionInputIndex = tokenIndex;
		this.overrideDecisionAlt = forcedAlt;
	}
	get overrideDecision() {
		return this.#overrideDecision;
	}
	get overrideDecisionInputIndex() {
		return this.#overrideDecisionInputIndex;
	}
	enterRecursionRule(localctx, state, ruleIndex, precedence) {
		this.parentContextStack.push([this.context, localctx.invokingState]);
		super.enterRecursionRule(localctx, state, ruleIndex, precedence);
	}
	get serializedATN() {
		throw new Error("The ParserInterpreter does not support the serializedATN property.");
	}
	visitState(p) {
		let predictedAlt = 1;
		if (p instanceof DecisionState) predictedAlt = this.visitDecisionState(p);
		const transition = p.transitions[predictedAlt - 1];
		switch (transition.transitionType) {
			case Transition.EPSILON:
				if (this.pushRecursionContextStates.get(p.stateNumber) && !(transition.target.constructor.stateType === ATNState.LOOP_END)) {
					const parentContext = this.parentContextStack[this.parentContextStack.length - 1];
					const localctx = this.createInterpreterRuleContext(parentContext[0], parentContext[1], this.context.ruleIndex);
					this.pushNewRecursionContext(localctx, this.#atn.ruleToStartState[p.ruleIndex].stateNumber, this.context.ruleIndex);
				}
				break;
			case Transition.ATOM:
				this.match(transition.label.minElement);
				break;
			case Transition.RANGE:
			case Transition.SET:
			case Transition.NOT_SET:
				if (!transition.matches(this.inputStream.LA(1), Token.MIN_USER_TOKEN_TYPE, 65535)) this.recoverInline();
				this.matchWildcard();
				break;
			case Transition.WILDCARD:
				this.matchWildcard();
				break;
			case Transition.RULE:
				const ruleStartState = transition.target;
				const ruleIndex = ruleStartState.ruleIndex;
				const newContext = this.createInterpreterRuleContext(this.context, p.stateNumber, ruleIndex);
				if (ruleStartState.isLeftRecursiveRule) this.enterRecursionRule(newContext, ruleStartState.stateNumber, ruleIndex, transition.precedence);
				else this.enterRule(newContext, transition.target.stateNumber, ruleIndex);
				break;
			case Transition.PREDICATE:
				const predicateTransition = transition;
				if (!this.sempred(this.context, predicateTransition.ruleIndex, predicateTransition.predIndex)) throw new FailedPredicateException(this);
				break;
			case Transition.ACTION:
				const actionTransition = transition;
				this.action(this.context, actionTransition.ruleIndex, actionTransition.actionIndex);
				break;
			case Transition.PRECEDENCE:
				if (!this.precpred(this.context, transition.precedence)) {
					const precedence = transition.precedence;
					throw new FailedPredicateException(this, `precpred(_ctx, ${precedence})`);
				}
				break;
			default: throw new Error("UnsupportedOperationException: Unrecognized ATN transition type.");
		}
		this.state = transition.target.stateNumber;
	}
	visitDecisionState(p) {
		let predictedAlt = 1;
		if (p.transitions.length > 1) {
			this.errorHandler.sync(this);
			const decision = p.decision;
			if (decision === this.#overrideDecision && this.inputStream.index === this.#overrideDecisionInputIndex && !this.overrideDecisionReached) {
				predictedAlt = this.overrideDecisionAlt;
				this.overrideDecisionReached = true;
			} else predictedAlt = this.interpreter.adaptivePredict(this.inputStream, decision, this.context);
		}
		return predictedAlt;
	}
	createInterpreterRuleContext(parent, invokingStateNumber, ruleIndex) {
		return new InterpreterRuleContext(ruleIndex, parent, invokingStateNumber);
	}
	visitRuleStopState(p) {
		if (this.#atn.ruleToStartState[p.ruleIndex].isLeftRecursiveRule) {
			const [parentContext, state] = this.parentContextStack.pop();
			this.unrollRecursionContexts(parentContext);
			this.state = state;
		} else this.exitRule();
		const ruleTransition = this.#atn.states[this.state].transitions[0];
		this.state = ruleTransition.followState.stateNumber;
	}
	recover(e) {
		const i = this.inputStream.index;
		this.errorHandler.recover(this, e);
		if (this.inputStream.index === i) {
			const tok = e.offendingToken;
			if (!tok) throw new Error("Expected exception to have an offending token");
			const source = tok.tokenSource;
			const sourcePair = [source, source?.inputStream ?? null];
			if (e instanceof InputMismatchException) {
				const expectedTokens = e.getExpectedTokens();
				if (!expectedTokens) throw new Error("Expected the exception to provide expected tokens");
				let expectedTokenType = Token.INVALID_TYPE;
				if (expectedTokens.length !== 0) expectedTokenType = expectedTokens.minElement;
				const errToken = this.getTokenFactory().create(sourcePair, expectedTokenType, tok.text, Token.DEFAULT_CHANNEL, -1, -1, tok.line, tok.column);
				this.context.addErrorNode(this.createErrorNode(this.context, errToken));
			} else {
				const errToken = this.getTokenFactory().create(sourcePair, Token.INVALID_TYPE, tok.text, Token.DEFAULT_CHANNEL, -1, -1, tok.line, tok.column);
				this.context.addErrorNode(this.createErrorNode(this.context, errToken));
			}
		}
	}
	recoverInline() {
		return this.errorHandler.recoverInline(this);
	}
};
var MultiMap = class extends Map {
	static {
		__name(this, "MultiMap");
	}
	map(key, value) {
		let elementsForKey = this.get(key);
		if (!elementsForKey) {
			elementsForKey = new Array();
			this.set(key, elementsForKey);
		}
		elementsForKey.push(value);
	}
	getPairs() {
		const pairs = new Array();
		for (const key of this.keys()) {
			const keys = this.get(key) ?? [];
			for (const value of keys) pairs.push([key, value]);
		}
		return pairs;
	}
	toString() {
		const entries = [];
		this.forEach((value, key) => {
			entries.push(`${key}=[${value.join(", ")}]`);
		});
		return `{${entries.join(", ")}}`;
	}
};
var CannotInvokeStartRuleError = class extends Error {
	static {
		__name(this, "CannotInvokeStartRuleError");
	}
	constructor(e) {
		super();
		this.cause = e;
	}
};
var RuleTagToken = class {
	static {
		__name(this, "RuleTagToken");
	}
	label;
	ruleName;
	bypassTokenType;
	constructor(ruleName, bypassTokenType, label) {
		this.ruleName = ruleName;
		this.bypassTokenType = bypassTokenType;
		this.label = label;
	}
	get channel() {
		return Token.DEFAULT_CHANNEL;
	}
	get text() {
		if (this.label !== void 0) return "<" + this.label + ":" + this.ruleName + ">";
		return "<" + this.ruleName + ">";
	}
	get type() {
		return this.bypassTokenType;
	}
	get line() {
		return 0;
	}
	get column() {
		return -1;
	}
	get tokenIndex() {
		return -1;
	}
	get start() {
		return -1;
	}
	get stop() {
		return -1;
	}
	get tokenSource() {
		return null;
	}
	get inputStream() {
		return null;
	}
	toString() {
		return this.ruleName + ":" + this.bypassTokenType;
	}
};
var StartRuleDoesNotConsumeFullPatternError = class extends Error {
	static {
		__name(this, "StartRuleDoesNotConsumeFullPatternError");
	}
};
var TagChunk = class extends Chunk {
	static {
		__name(this, "TagChunk");
	}
	tag;
	label;
	constructor(...args) {
		let label;
		let tag;
		if (args.length === 1) tag = args[0];
		else {
			label = args[0];
			tag = args[1];
		}
		super();
		if (!tag) throw new Error("tag cannot be null or empty");
		this.label = label;
		this.tag = tag;
	}
	toString() {
		if (this.label !== void 0) return this.label + ":" + this.tag;
		return this.tag;
	}
};
var TextChunk = class extends Chunk {
	static {
		__name(this, "TextChunk");
	}
	text;
	constructor(text) {
		super();
		this.text = text;
	}
	toString() {
		return "'" + this.text + "'";
	}
};
var TokenTagToken = class extends CommonToken {
	static {
		__name(this, "TokenTagToken");
	}
	tokenName;
	label;
	constructor(tokenName, type, label) {
		super({
			type,
			source: CommonToken.EMPTY_SOURCE
		});
		this.tokenName = tokenName;
		this.label = label;
	}
	get text() {
		if (this.label !== void 0) return "<" + this.label + ":" + this.tokenName + ">";
		return "<" + this.tokenName + ">";
	}
	toString() {
		return this.tokenName + ":" + this.type;
	}
};
var ParseTreePatternMatcher = class {
	static {
		__name(this, "ParseTreePatternMatcher");
	}
	start = "<";
	stop = ">";
	escape = "\\";
	lexer;
	parser;
	constructor(lexer, parser) {
		this.lexer = lexer;
		this.parser = parser;
	}
	setDelimiters(start, stop, escapeLeft) {
		if (start === null || start.length === 0) throw new Error("start cannot be null or empty");
		if (stop === null || stop.length === 0) throw new Error("stop cannot be null or empty");
		this.start = start;
		this.stop = stop;
		this.escape = escapeLeft;
	}
	matches(...args) {
		switch (args.length) {
			case 2: {
				const [tree, pattern] = args;
				const labels = new MultiMap();
				return this.matchImpl(tree, pattern.getPatternTree(), labels) === null;
			}
			case 3: {
				const [tree, pattern, patternRuleIndex] = args;
				const p = this.compile(pattern, patternRuleIndex);
				return this.matches(tree, p);
			}
			default: throw new Error("Invalid number of arguments");
		}
	}
	match(...args) {
		switch (args.length) {
			case 2: {
				const [tree, pattern] = args;
				const labels = new MultiMap();
				return new ParseTreeMatch(tree, pattern, labels, this.matchImpl(tree, pattern.getPatternTree(), labels));
			}
			case 3: {
				const [tree, pattern, patternRuleIndex] = args;
				const p = this.compile(pattern, patternRuleIndex);
				return this.match(tree, p);
			}
			default: throw new Error("Invalid number of arguments");
		}
	}
	compile(pattern, patternRuleIndex) {
		const tokens = new CommonTokenStream(new ListTokenSource(this.tokenize(pattern)));
		const parserInterp = new ParserInterpreter(this.parser.grammarFileName, this.parser.vocabulary, this.parser.ruleNames, this.parser.getATNWithBypassAlts(), tokens);
		parserInterp.removeErrorListeners();
		let tree = null;
		try {
			parserInterp.errorHandler = new BailErrorStrategy();
			tree = parserInterp.parse(patternRuleIndex);
		} catch (error) {
			if (error instanceof ParseCancellationException) throw error.cause;
			else if (error instanceof RecognitionException) throw error;
			else if (error instanceof Error) throw new CannotInvokeStartRuleError(error);
			else throw error;
		}
		if (tokens.LA(1) !== Token.EOF) throw new StartRuleDoesNotConsumeFullPatternError();
		return new ParseTreePattern(this, pattern, patternRuleIndex, tree);
	}
	getLexer() {
		return this.lexer;
	}
	getParser() {
		return this.parser;
	}
	tokenize(pattern) {
		const chunks = this.split(pattern);
		const tokens = new Array();
		for (const chunk of chunks) if (chunk instanceof TagChunk) {
			const tagChunk = chunk;
			const char = tagChunk.tag[0];
			if (char === char.toUpperCase()) {
				const ttype = this.parser.getTokenType(tagChunk.tag);
				if (ttype === Token.INVALID_TYPE) throw new Error("Unknown token " + tagChunk.tag + " in pattern: " + pattern);
				const t = new TokenTagToken(tagChunk.tag, ttype, tagChunk.label);
				tokens.push(t);
			} else if (char === char.toLowerCase()) {
				const ruleIndex = this.parser.getRuleIndex(tagChunk.tag);
				if (ruleIndex === -1) throw new Error("Unknown rule " + tagChunk.tag + " in pattern: " + pattern);
				const ruleImaginaryTokenType = this.parser.getATNWithBypassAlts().ruleToTokenType[ruleIndex];
				tokens.push(new RuleTagToken(tagChunk.tag, ruleImaginaryTokenType, tagChunk.label));
			} else throw new Error("invalid tag: " + tagChunk.tag + " in pattern: " + pattern);
		} else {
			const textChunk = chunk;
			const input = CharStream.fromString(textChunk.text);
			this.lexer.inputStream = input;
			let t = this.lexer.nextToken();
			while (t.type !== Token.EOF) {
				tokens.push(t);
				t = this.lexer.nextToken();
			}
		}
		return tokens;
	}
	split(pattern) {
		let p = 0;
		const n2 = pattern.length;
		const chunks = new Array();
		const starts = new Array();
		const stops = new Array();
		while (p < n2) if (p === pattern.indexOf(this.escape + this.start, p)) p += this.escape.length + this.start.length;
		else if (p === pattern.indexOf(this.escape + this.stop, p)) p += this.escape.length + this.stop.length;
		else if (p === pattern.indexOf(this.start, p)) {
			starts.push(p);
			p += this.start.length;
		} else if (p === pattern.indexOf(this.stop, p)) {
			stops.push(p);
			p += this.stop.length;
		} else p++;
		if (starts.length > stops.length) throw new Error("unterminated tag in pattern: " + pattern);
		if (starts.length < stops.length) throw new Error("missing start tag in pattern: " + pattern);
		const tagCount = starts.length;
		for (let i = 0; i < tagCount; i++) if (starts[i] >= stops[i]) throw new Error("tag delimiters out of order in pattern: " + pattern);
		if (tagCount === 0) {
			const text = pattern.substring(0, n2);
			chunks.push(new TextChunk(text));
		}
		if (tagCount > 0 && starts[0] > 0) {
			const text = pattern.substring(0, starts[0]);
			chunks.push(new TextChunk(text));
		}
		for (let i = 0; i < tagCount; i++) {
			const tag = pattern.substring(starts[i] + this.start.length, stops[i]);
			let ruleOrToken = tag;
			let label;
			const colon = tag.indexOf(":");
			if (colon >= 0) {
				label = tag.substring(0, colon);
				ruleOrToken = tag.substring(colon + 1, tag.length);
			}
			chunks.push(new TagChunk(label, ruleOrToken));
			if (i + 1 < tagCount) {
				const text = pattern.substring(stops[i] + this.stop.length, starts[i + 1]);
				chunks.push(new TextChunk(text));
			}
		}
		if (tagCount > 0) {
			const afterLastTag = stops[tagCount - 1] + this.stop.length;
			if (afterLastTag < n2) {
				const text = pattern.substring(afterLastTag, n2);
				chunks.push(new TextChunk(text));
			}
		}
		for (let i = 0; i < chunks.length; i++) {
			const c = chunks[i];
			if (c instanceof TextChunk) {
				const tc = c;
				const unescaped = tc.text.replaceAll(this.escape, "");
				if (unescaped.length < tc.text.length) chunks[i] = new TextChunk(unescaped);
			}
		}
		return chunks;
	}
	matchImpl(tree, patternTree, labels) {
		if (tree instanceof TerminalNode && patternTree instanceof TerminalNode) {
			const t1 = tree;
			const t2 = patternTree;
			let mismatchedNode;
			if (t1.getSymbol().type === t2.getSymbol().type) {
				if (t2.getSymbol() instanceof TokenTagToken) {
					const tokenTagToken = t2.getSymbol();
					labels.map(tokenTagToken.tokenName, tree);
					if (tokenTagToken.label !== void 0) labels.map(tokenTagToken.label, tree);
				} else if (t1.getText() === t2.getText()) {} else if (!mismatchedNode) mismatchedNode = t1;
			} else if (!mismatchedNode) mismatchedNode = t1;
			return mismatchedNode;
		}
		if (tree instanceof ParserRuleContext && patternTree instanceof ParserRuleContext) {
			let mismatchedNode;
			const ruleTagToken = this.getRuleTagToken(patternTree);
			if (ruleTagToken) {
				if (tree.ruleIndex === patternTree.ruleIndex) {
					labels.map(ruleTagToken.ruleName, tree);
					if (ruleTagToken.label) labels.map(ruleTagToken.label, tree);
				} else if (!mismatchedNode) mismatchedNode = tree;
				return mismatchedNode;
			}
			if (tree.getChildCount() !== patternTree.getChildCount()) {
				if (!mismatchedNode) mismatchedNode = tree;
				return mismatchedNode;
			}
			const n2 = tree.getChildCount();
			for (let i = 0; i < n2; i++) {
				const childMatch = this.matchImpl(tree.getChild(i), patternTree.getChild(i), labels);
				if (childMatch) return childMatch;
			}
			return mismatchedNode;
		}
		return tree;
	}
	getRuleTagToken(t) {
		if (t instanceof ParserRuleContext) {
			if (t.getChildCount() === 1 && t.getChild(0) instanceof TerminalNode) {
				const c = t.getChild(0);
				if (c.getSymbol() instanceof RuleTagToken) return c.getSymbol();
			}
		}
	}
};
var DiagnosticErrorListener = class extends BaseErrorListener {
	static {
		__name(this, "DiagnosticErrorListener");
	}
	exactOnly;
	constructor(exactOnly) {
		super();
		this.exactOnly = exactOnly ?? true;
	}
	reportAmbiguity = /* @__PURE__ */ __name((recognizer, dfa, startIndex, stopIndex, exact, ambigAlts, configs) => {
		if (this.exactOnly && !exact) return;
		const message = `reportAmbiguity d=${this.getDecisionDescription(recognizer, dfa)}: ambigAlts=${this.getConflictingAlts(ambigAlts, configs)}, input='${recognizer.tokenStream?.getTextFromInterval(Interval.of(startIndex, stopIndex))}'`;
		recognizer.notifyErrorListeners(message, null, null);
	}, "reportAmbiguity");
	reportAttemptingFullContext = /* @__PURE__ */ __name((recognizer, dfa, startIndex, stopIndex, _conflictingAlts, _configs) => {
		const message = `reportAttemptingFullContext d=${this.getDecisionDescription(recognizer, dfa)}, input='${recognizer.tokenStream?.getTextFromInterval(Interval.of(startIndex, stopIndex))}'`;
		recognizer.notifyErrorListeners(message, null, null);
	}, "reportAttemptingFullContext");
	reportContextSensitivity = /* @__PURE__ */ __name((recognizer, dfa, startIndex, stopIndex, _prediction, _configs) => {
		const message = `reportContextSensitivity d=${this.getDecisionDescription(recognizer, dfa)}, input='${recognizer.tokenStream?.getTextFromInterval(Interval.of(startIndex, stopIndex))}'`;
		recognizer.notifyErrorListeners(message, null, null);
	}, "reportContextSensitivity");
	getDecisionDescription = /* @__PURE__ */ __name((recognizer, dfa) => {
		const decision = dfa.decision;
		const ruleIndex = dfa.atnStartState.ruleIndex;
		const ruleNames = recognizer.ruleNames;
		if (ruleIndex < 0 || ruleIndex >= ruleNames.length) return decision.toString();
		const ruleName = ruleNames[ruleIndex];
		if (ruleName.length === 0) return decision.toString();
		return `${decision} (${ruleName})`;
	}, "getDecisionDescription");
	getConflictingAlts = /* @__PURE__ */ __name((reportedAlts, configs) => {
		if (reportedAlts) return reportedAlts;
		const result = new BitSet();
		for (let i = 0; i < configs.configs.length; i++) result.set(configs.configs[i].alt);
		return result;
	}, "getConflictingAlts");
};
var LexerInterpreter = class extends Lexer {
	static {
		__name(this, "LexerInterpreter");
	}
	decisionToDFA;
	sharedContextCache = new PredictionContextCache();
	#grammarFileName;
	#atn;
	#ruleNames;
	#channelNames;
	#modeNames;
	#vocabulary;
	constructor(grammarFileName, vocabulary, ruleNames, channelNames, modeNames, atn, input) {
		super(input);
		if (atn.grammarType !== ATN.LEXER) throw new Error("IllegalArgumentException: The ATN must be a lexer ATN.");
		this.#grammarFileName = grammarFileName;
		this.#atn = atn;
		this.#ruleNames = ruleNames.slice(0);
		this.#channelNames = channelNames.slice(0);
		this.#modeNames = modeNames.slice(0);
		this.#vocabulary = vocabulary;
		this.decisionToDFA = atn.decisionToState.map((ds, i) => {
			return new DFA(ds, i);
		});
		this.interpreter = new LexerATNSimulator(this, atn, this.decisionToDFA, this.sharedContextCache);
	}
	get atn() {
		return this.#atn;
	}
	get grammarFileName() {
		return this.#grammarFileName;
	}
	get ruleNames() {
		return this.#ruleNames;
	}
	get channelNames() {
		return this.#channelNames;
	}
	get modeNames() {
		return this.#modeNames;
	}
	get vocabulary() {
		return this.#vocabulary;
	}
	get serializedATN() {
		throw new Error("The LexerInterpreter does not support the serializedATN property.");
	}
};
var RuntimeMetaData = class _RuntimeMetaData {
	static {
		__name(this, "RuntimeMetaData");
	}
	static VERSION = "4.13.1";
	static getRuntimeVersion() {
		return _RuntimeMetaData.VERSION;
	}
	static checkVersion(generatingToolVersion, compileTimeVersion) {
		const runtimeVersion = _RuntimeMetaData.VERSION;
		let runtimeConflictsWithGeneratingTool = false;
		let runtimeConflictsWithCompileTimeTool = false;
		runtimeConflictsWithGeneratingTool = runtimeVersion !== generatingToolVersion && _RuntimeMetaData.getMajorMinorVersion(runtimeVersion) !== _RuntimeMetaData.getMajorMinorVersion(generatingToolVersion);
		runtimeConflictsWithCompileTimeTool = runtimeVersion !== compileTimeVersion && _RuntimeMetaData.getMajorMinorVersion(runtimeVersion) !== _RuntimeMetaData.getMajorMinorVersion(compileTimeVersion);
		if (runtimeConflictsWithGeneratingTool) console.error(`ANTLR Tool version ${generatingToolVersion} used for code generation does not match the current runtime version ${runtimeVersion}`);
		if (runtimeConflictsWithCompileTimeTool) console.error(`ANTLR Runtime version ${compileTimeVersion} used for parser compilation does not match the current runtime version ${runtimeVersion}`);
	}
	static getMajorMinorVersion(version) {
		const firstDot = version.indexOf(".");
		const secondDot = firstDot >= 0 ? version.indexOf(".", firstDot + 1) : -1;
		const firstDash = version.indexOf("-");
		let referenceLength = version.length;
		if (secondDot >= 0) referenceLength = Math.min(referenceLength, secondDot);
		if (firstDash >= 0) referenceLength = Math.min(referenceLength, firstDash);
		return version.substring(0, referenceLength);
	}
};
var TokenStreamRewriter = class _TokenStreamRewriter {
	static {
		__name(this, "TokenStreamRewriter");
	}
	static DEFAULT_PROGRAM_NAME = "default";
	static PROGRAM_INIT_SIZE = 100;
	static MIN_TOKEN_INDEX = 0;
	tokens;
	programs = /* @__PURE__ */ new Map();
	lastRewriteTokenIndexes;
	constructor(tokens) {
		this.tokens = tokens;
	}
	getTokenStream() {
		return this.tokens;
	}
	insertAfter(tokenOrIndex, text, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		let index;
		if (typeof tokenOrIndex === "number") index = tokenOrIndex;
		else index = tokenOrIndex.tokenIndex;
		const rewrites = this.getProgram(programName);
		const op = new InsertAfterOp(this.tokens, index, rewrites.length, text);
		rewrites.push(op);
	}
	insertBefore(tokenOrIndex, text, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		let index;
		if (typeof tokenOrIndex === "number") index = tokenOrIndex;
		else index = tokenOrIndex.tokenIndex;
		const rewrites = this.getProgram(programName);
		const op = new InsertBeforeOp(this.tokens, index, rewrites.length, text);
		rewrites.push(op);
	}
	replaceSingle(tokenOrIndex, text, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		this.replace(tokenOrIndex, tokenOrIndex, text, programName);
	}
	replace(from, to, text, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		if (typeof from !== "number") from = from.tokenIndex;
		if (typeof to !== "number") to = to.tokenIndex;
		if (from > to || from < 0 || to < 0 || to >= this.tokens.size) throw new RangeError(`replace: range invalid: ${from}..${to}(size=${this.tokens.size})`);
		const rewrites = this.getProgram(programName);
		const op = new ReplaceOp(this.tokens, from, to, rewrites.length, text);
		rewrites.push(op);
	}
	delete(from, to, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		if (to == null) to = from;
		this.replace(from, to, null, programName);
	}
	getProgram(name) {
		let is = this.programs.get(name);
		if (is == null) is = this.initializeProgram(name);
		return is;
	}
	initializeProgram(name) {
		const is = [];
		this.programs.set(name, is);
		return is;
	}
	getText(intervalOrProgram, programName = _TokenStreamRewriter.DEFAULT_PROGRAM_NAME) {
		let interval;
		if (intervalOrProgram instanceof Interval) interval = intervalOrProgram;
		else interval = new Interval(0, this.tokens.size - 1);
		if (typeof intervalOrProgram === "string") programName = intervalOrProgram;
		const rewrites = this.programs.get(programName);
		let start = interval.start;
		let stop = interval.stop;
		if (stop > this.tokens.size - 1) stop = this.tokens.size - 1;
		if (start < 0) start = 0;
		if (rewrites == null || rewrites.length === 0) return this.tokens.getTextFromInterval(new Interval(start, stop));
		const buf = [];
		const indexToOp = this.reduceToSingleOperationPerIndex(rewrites);
		let i = start;
		while (i <= stop && i < this.tokens.size) {
			const op = indexToOp.get(i);
			indexToOp.delete(i);
			const t = this.tokens.get(i);
			if (op == null) {
				if (t.type !== Token.EOF) buf.push(String(t.text));
				i++;
			} else i = op.execute(buf);
		}
		if (stop === this.tokens.size - 1) {
			for (const op of indexToOp.values()) if (op && op.index >= this.tokens.size - 1) buf.push(String(op.text));
		}
		return buf.join("");
	}
	reduceToSingleOperationPerIndex(rewrites) {
		for (let i = 0; i < rewrites.length; i++) {
			const op = rewrites[i];
			if (op == null) continue;
			if (!(op instanceof ReplaceOp)) continue;
			const rop = op;
			const inserts = this.getKindOfOps(rewrites, InsertBeforeOp, i);
			for (const iop of inserts) if (iop.index === rop.index) {
				rewrites[iop.instructionIndex] = null;
				rop.text = String(iop.text) + (rop.text != null ? rop.text.toString() : "");
			} else if (iop.index > rop.index && iop.index <= rop.lastIndex) rewrites[iop.instructionIndex] = null;
			const prevReplaces = this.getKindOfOps(rewrites, ReplaceOp, i);
			for (const prevRop of prevReplaces) {
				if (prevRop.index >= rop.index && prevRop.lastIndex <= rop.lastIndex) {
					rewrites[prevRop.instructionIndex] = null;
					continue;
				}
				const disjoint = prevRop.lastIndex < rop.index || prevRop.index > rop.lastIndex;
				if (prevRop.text == null && rop.text == null && !disjoint) {
					rewrites[prevRop.instructionIndex] = null;
					rop.index = Math.min(prevRop.index, rop.index);
					rop.lastIndex = Math.max(prevRop.lastIndex, rop.lastIndex);
				} else if (!disjoint) throw new Error(`replace op boundaries of ${rop} overlap with previous ${prevRop}`);
			}
		}
		for (let i = 0; i < rewrites.length; i++) {
			const op = rewrites[i];
			if (op == null) continue;
			if (!(op instanceof InsertBeforeOp)) continue;
			const iop = op;
			const prevInserts = this.getKindOfOps(rewrites, InsertBeforeOp, i);
			for (const prevIop of prevInserts) if (prevIop.index === iop.index) {
				if (prevIop instanceof InsertAfterOp) {
					iop.text = this.catOpText(prevIop.text, iop.text);
					rewrites[prevIop.instructionIndex] = null;
				} else if (prevIop instanceof InsertBeforeOp) {
					iop.text = this.catOpText(iop.text, prevIop.text);
					rewrites[prevIop.instructionIndex] = null;
				}
			}
			const prevReplaces = this.getKindOfOps(rewrites, ReplaceOp, i);
			for (const rop of prevReplaces) {
				if (iop.index === rop.index) {
					rop.text = this.catOpText(iop.text, rop.text);
					rewrites[i] = null;
					continue;
				}
				if (iop.index >= rop.index && iop.index <= rop.lastIndex) throw new Error(`insert op ${iop} within boundaries of previous ${rop}`);
			}
		}
		const m2 = /* @__PURE__ */ new Map();
		for (const op of rewrites) {
			if (op == null) continue;
			if (m2.get(op.index) != null) throw new Error("should only be one op per index");
			m2.set(op.index, op);
		}
		return m2;
	}
	catOpText(a, b) {
		let x = "";
		let y = "";
		if (a != null) x = a.toString();
		if (b != null) y = b.toString();
		return x + y;
	}
	getKindOfOps(rewrites, kind, before) {
		return rewrites.slice(0, before).filter((op) => {
			return op && op instanceof kind;
		});
	}
};
var RewriteOperation = class {
	static {
		__name(this, "RewriteOperation");
	}
	instructionIndex;
	index;
	text;
	tokens;
	constructor(tokens, index, instructionIndex, text) {
		this.tokens = tokens;
		this.instructionIndex = instructionIndex;
		this.index = index;
		this.text = text === void 0 ? "" : text;
	}
	execute(_buf) {
		return this.index;
	}
	toString() {
		return "<RewriteOperation@" + this.tokens.get(this.index) + ":\"" + this.text + "\">";
	}
};
var InsertBeforeOp = class extends RewriteOperation {
	static {
		__name(this, "InsertBeforeOp");
	}
	constructor(tokens, index, instructionIndex, text) {
		super(tokens, index, instructionIndex, text);
	}
	execute(buf) {
		if (this.text) buf.push(this.text.toString());
		if (this.tokens.get(this.index).type !== Token.EOF) buf.push(String(this.tokens.get(this.index).text));
		return this.index + 1;
	}
	toString() {
		return "<InsertBeforeOp@" + this.tokens.get(this.index) + ":\"" + this.text + "\">";
	}
};
var InsertAfterOp = class extends InsertBeforeOp {
	static {
		__name(this, "InsertAfterOp");
	}
	constructor(tokens, index, instructionIndex, text) {
		super(tokens, index + 1, instructionIndex, text);
	}
	toString() {
		return "<InsertAfterOp@" + this.tokens.get(this.index) + ":\"" + this.text + "\">";
	}
};
var ReplaceOp = class extends RewriteOperation {
	static {
		__name(this, "ReplaceOp");
	}
	lastIndex;
	constructor(tokens, from, to, instructionIndex, text) {
		super(tokens, from, instructionIndex, text);
		this.lastIndex = to;
	}
	execute(buf) {
		if (this.text) buf.push(this.text.toString());
		return this.lastIndex + 1;
	}
	toString() {
		if (this.text == null) return "<DeleteOp@" + this.tokens.get(this.index) + ".." + this.tokens.get(this.lastIndex) + ">";
		return "<ReplaceOp@" + this.tokens.get(this.index) + ".." + this.tokens.get(this.lastIndex) + ":\"" + this.text + "\">";
	}
};
var UnbufferedTokenStream = class {
	static {
		__name(this, "UnbufferedTokenStream");
	}
	tokenSource;
	tokens;
	n;
	p = 0;
	numMarkers = 0;
	lastToken;
	lastTokenBufferStart;
	currentTokenIndex = 0;
	constructor(tokenSource, bufferSize) {
		this.tokenSource = tokenSource;
		bufferSize = bufferSize ?? 256;
		this.tokens = new Array(bufferSize);
		this.n = 0;
		this.fill(1);
	}
	get(i) {
		const bufferStartIndex = this.getBufferStartIndex();
		if (i < bufferStartIndex || i >= bufferStartIndex + this.n) throw new Error("get(" + i + ") outside buffer: " + bufferStartIndex + ".." + (bufferStartIndex + this.n));
		return this.tokens[i - bufferStartIndex];
	}
	LT(i) {
		if (i === -1) return this.lastToken;
		this.sync(i);
		const index = this.p + i - 1;
		if (index < 0) throw new Error("LT(" + i + ") gives negative index");
		if (index >= this.n) return this.tokens[this.n - 1];
		return this.tokens[index];
	}
	LA(i) {
		return this.LT(i).type;
	}
	getText() {
		return "";
	}
	getTextFromContext(ctx) {
		return this.getTextFromInterval(ctx.getSourceInterval());
	}
	getTextFromInterval(interval) {
		const bufferStartIndex = this.getBufferStartIndex();
		const bufferStopIndex = bufferStartIndex + this.tokens.length - 1;
		const start = interval.start;
		const stop = interval.stop;
		if (start < bufferStartIndex || stop > bufferStopIndex) throw new Error("interval " + interval + " not in token buffer window: " + bufferStartIndex + ".." + bufferStopIndex);
		const a = start - bufferStartIndex;
		const b = stop - bufferStartIndex;
		let result = "";
		for (let i = a; i <= b; i++) {
			const t = this.tokens[i];
			result += t.text;
		}
		return result;
	}
	getTextFromRange(start, stop) {
		return this.getTextFromInterval(Interval.of(start.tokenIndex, stop.tokenIndex));
	}
	consume() {
		if (this.LA(1) === Token.EOF) throw new Error("cannot consume EOF");
		this.lastToken = this.tokens[this.p];
		if (this.p === this.n - 1 && this.numMarkers === 0) {
			this.n = 0;
			this.p = -1;
			this.lastTokenBufferStart = this.lastToken;
		}
		this.p++;
		this.currentTokenIndex++;
		this.sync(1);
	}
	mark() {
		if (this.numMarkers === 0) this.lastTokenBufferStart = this.lastToken;
		const mark = -this.numMarkers - 1;
		this.numMarkers++;
		return mark;
	}
	release(marker) {
		if (marker !== -this.numMarkers) throw new Error("release() called with an invalid marker.");
		this.numMarkers--;
		if (this.numMarkers === 0) {
			if (this.p > 0) {
				this.tokens.copyWithin(0, this.p, this.n);
				this.n = this.n - this.p;
				this.p = 0;
			}
			this.lastTokenBufferStart = this.lastToken;
		}
	}
	get index() {
		return this.currentTokenIndex;
	}
	seek(index) {
		if (index === this.currentTokenIndex) return;
		if (index > this.currentTokenIndex) {
			this.sync(index - this.currentTokenIndex);
			index = Math.min(index, this.getBufferStartIndex() + this.n - 1);
		}
		const bufferStartIndex = this.getBufferStartIndex();
		const i = index - bufferStartIndex;
		if (i < 0) throw new Error("cannot seek to negative index " + index);
		else if (i >= this.n) throw new Error("seek to index outside buffer: " + index + " not in " + bufferStartIndex + ".." + (bufferStartIndex + this.n));
		this.p = i;
		this.currentTokenIndex = index;
		if (this.p === 0) this.lastToken = this.lastTokenBufferStart;
		else this.lastToken = this.tokens[this.p - 1];
	}
	get size() {
		throw new Error("Unbuffered stream cannot know its size");
	}
	getSourceName() {
		return this.tokenSource.sourceName;
	}
	setLine(line) {
		this.tokenSource.line = line;
	}
	setColumn(column) {
		this.tokenSource.column = column;
	}
	sync(want) {
		const need = this.p + want - 1 - this.n + 1;
		if (need > 0) this.fill(need);
	}
	fill(n2) {
		for (let i = 0; i < n2; i++) {
			if (this.n > 0 && this.tokens[this.n - 1].type === Token.EOF) return i;
			const t = this.tokenSource.nextToken();
			this.add(t);
		}
		return n2;
	}
	add(t) {
		if (this.n >= this.tokens.length) this.tokens.length = this.tokens.length * 2;
		if (isWritableToken(t)) t.setTokenIndex(this.getBufferStartIndex() + this.n);
		this.tokens[this.n++] = t;
	}
	getBufferStartIndex() {
		return this.currentTokenIndex - this.p;
	}
};

// node_modules/@a2ui/agent/src/inference-formats/express/generated/ExpressLexer.js
var ExpressLexer = class ExpressLexer extends Lexer {
	constructor(input) {
		super(input);
		this.interpreter = new LexerATNSimulator(this, ExpressLexer._ATN, ExpressLexer.decisionsToDFA, new PredictionContextCache());
	}
	get grammarFileName() {
		return "Express.g4";
	}
	get literalNames() {
		return ExpressLexer.literalNames;
	}
	get symbolicNames() {
		return ExpressLexer.symbolicNames;
	}
	get ruleNames() {
		return ExpressLexer.ruleNames;
	}
	get serializedATN() {
		return ExpressLexer._serializedATN;
	}
	get channelNames() {
		return ExpressLexer.channelNames;
	}
	get modeNames() {
		return ExpressLexer.modeNames;
	}
	static get _ATN() {
		if (!ExpressLexer.__ATN) ExpressLexer.__ATN = new ATNDeserializer().deserialize(ExpressLexer._serializedATN);
		return ExpressLexer.__ATN;
	}
	get vocabulary() {
		return ExpressLexer.vocabulary;
	}
};
ExpressLexer.T__0 = 1;
ExpressLexer.T__1 = 2;
ExpressLexer.T__2 = 3;
ExpressLexer.T__3 = 4;
ExpressLexer.T__4 = 5;
ExpressLexer.T__5 = 6;
ExpressLexer.T__6 = 7;
ExpressLexer.T__7 = 8;
ExpressLexer.T__8 = 9;
ExpressLexer.T__9 = 10;
ExpressLexer.T__10 = 11;
ExpressLexer.RAW_TRIPLE_STRING = 12;
ExpressLexer.TRIPLE_STRING = 13;
ExpressLexer.RAW_STRING = 14;
ExpressLexer.STANDARD_STRING = 15;
ExpressLexer.PATH = 16;
ExpressLexer.CHECK = 17;
ExpressLexer.NUMBER = 18;
ExpressLexer.BOOLEAN = 19;
ExpressLexer.IDENTIFIER = 20;
ExpressLexer.SYSTEM_IDENTIFIER = 21;
ExpressLexer.COMMENT = 22;
ExpressLexer.BLOCK_COMMENT = 23;
ExpressLexer.SEMICOLON = 24;
ExpressLexer.WS = 25;
ExpressLexer.channelNames = ["DEFAULT_TOKEN_CHANNEL", "HIDDEN"];
ExpressLexer.literalNames = [
	null,
	"'='",
	"'['",
	"','",
	"']'",
	"'{'",
	"'}'",
	"':'",
	"'('",
	"')'",
	"'_'",
	"'null'",
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	"';'"
];
ExpressLexer.symbolicNames = [
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	"RAW_TRIPLE_STRING",
	"TRIPLE_STRING",
	"RAW_STRING",
	"STANDARD_STRING",
	"PATH",
	"CHECK",
	"NUMBER",
	"BOOLEAN",
	"IDENTIFIER",
	"SYSTEM_IDENTIFIER",
	"COMMENT",
	"BLOCK_COMMENT",
	"SEMICOLON",
	"WS"
];
ExpressLexer.modeNames = ["DEFAULT_MODE"];
ExpressLexer.ruleNames = [
	"T__0",
	"T__1",
	"T__2",
	"T__3",
	"T__4",
	"T__5",
	"T__6",
	"T__7",
	"T__8",
	"T__9",
	"T__10",
	"RAW_TRIPLE_STRING",
	"TRIPLE_STRING",
	"RAW_STRING",
	"STANDARD_STRING",
	"PATH",
	"CHECK",
	"NUMBER",
	"BOOLEAN",
	"IDENTIFIER",
	"SYSTEM_IDENTIFIER",
	"COMMENT",
	"BLOCK_COMMENT",
	"SEMICOLON",
	"WS"
];
ExpressLexer._serializedATN = [
	4,
	0,
	25,
	243,
	6,
	-1,
	2,
	0,
	7,
	0,
	2,
	1,
	7,
	1,
	2,
	2,
	7,
	2,
	2,
	3,
	7,
	3,
	2,
	4,
	7,
	4,
	2,
	5,
	7,
	5,
	2,
	6,
	7,
	6,
	2,
	7,
	7,
	7,
	2,
	8,
	7,
	8,
	2,
	9,
	7,
	9,
	2,
	10,
	7,
	10,
	2,
	11,
	7,
	11,
	2,
	12,
	7,
	12,
	2,
	13,
	7,
	13,
	2,
	14,
	7,
	14,
	2,
	15,
	7,
	15,
	2,
	16,
	7,
	16,
	2,
	17,
	7,
	17,
	2,
	18,
	7,
	18,
	2,
	19,
	7,
	19,
	2,
	20,
	7,
	20,
	2,
	21,
	7,
	21,
	2,
	22,
	7,
	22,
	2,
	23,
	7,
	23,
	2,
	24,
	7,
	24,
	1,
	0,
	1,
	0,
	1,
	1,
	1,
	1,
	1,
	2,
	1,
	2,
	1,
	3,
	1,
	3,
	1,
	4,
	1,
	4,
	1,
	5,
	1,
	5,
	1,
	6,
	1,
	6,
	1,
	7,
	1,
	7,
	1,
	8,
	1,
	8,
	1,
	9,
	1,
	9,
	1,
	10,
	1,
	10,
	1,
	10,
	1,
	10,
	1,
	10,
	1,
	11,
	1,
	11,
	1,
	11,
	1,
	11,
	1,
	11,
	1,
	11,
	5,
	11,
	83,
	8,
	11,
	10,
	11,
	12,
	11,
	86,
	9,
	11,
	1,
	11,
	1,
	11,
	1,
	11,
	1,
	11,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	5,
	12,
	99,
	8,
	12,
	10,
	12,
	12,
	12,
	102,
	9,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	13,
	1,
	13,
	1,
	13,
	5,
	13,
	111,
	8,
	13,
	10,
	13,
	12,
	13,
	114,
	9,
	13,
	1,
	13,
	1,
	13,
	1,
	14,
	1,
	14,
	1,
	14,
	1,
	14,
	5,
	14,
	122,
	8,
	14,
	10,
	14,
	12,
	14,
	125,
	9,
	14,
	1,
	14,
	1,
	14,
	1,
	15,
	1,
	15,
	5,
	15,
	131,
	8,
	15,
	10,
	15,
	12,
	15,
	134,
	9,
	15,
	1,
	16,
	1,
	16,
	1,
	16,
	5,
	16,
	139,
	8,
	16,
	10,
	16,
	12,
	16,
	142,
	9,
	16,
	1,
	17,
	3,
	17,
	145,
	8,
	17,
	1,
	17,
	4,
	17,
	148,
	8,
	17,
	11,
	17,
	12,
	17,
	149,
	1,
	17,
	1,
	17,
	5,
	17,
	154,
	8,
	17,
	10,
	17,
	12,
	17,
	157,
	9,
	17,
	3,
	17,
	159,
	8,
	17,
	1,
	17,
	1,
	17,
	4,
	17,
	163,
	8,
	17,
	11,
	17,
	12,
	17,
	164,
	3,
	17,
	167,
	8,
	17,
	1,
	17,
	1,
	17,
	3,
	17,
	171,
	8,
	17,
	1,
	17,
	4,
	17,
	174,
	8,
	17,
	11,
	17,
	12,
	17,
	175,
	3,
	17,
	178,
	8,
	17,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	1,
	18,
	3,
	18,
	189,
	8,
	18,
	1,
	19,
	1,
	19,
	5,
	19,
	193,
	8,
	19,
	10,
	19,
	12,
	19,
	196,
	9,
	19,
	1,
	20,
	1,
	20,
	1,
	20,
	5,
	20,
	201,
	8,
	20,
	10,
	20,
	12,
	20,
	204,
	9,
	20,
	1,
	21,
	1,
	21,
	1,
	21,
	3,
	21,
	209,
	8,
	21,
	1,
	21,
	5,
	21,
	212,
	8,
	21,
	10,
	21,
	12,
	21,
	215,
	9,
	21,
	1,
	21,
	1,
	21,
	1,
	22,
	1,
	22,
	1,
	22,
	1,
	22,
	5,
	22,
	223,
	8,
	22,
	10,
	22,
	12,
	22,
	226,
	9,
	22,
	1,
	22,
	1,
	22,
	1,
	22,
	1,
	22,
	1,
	22,
	1,
	23,
	1,
	23,
	1,
	23,
	1,
	23,
	1,
	24,
	4,
	24,
	238,
	8,
	24,
	11,
	24,
	12,
	24,
	239,
	1,
	24,
	1,
	24,
	4,
	84,
	100,
	123,
	224,
	0,
	25,
	1,
	1,
	3,
	2,
	5,
	3,
	7,
	4,
	9,
	5,
	11,
	6,
	13,
	7,
	15,
	8,
	17,
	9,
	19,
	10,
	21,
	11,
	23,
	12,
	25,
	13,
	27,
	14,
	29,
	15,
	31,
	16,
	33,
	17,
	35,
	18,
	37,
	19,
	39,
	20,
	41,
	21,
	43,
	22,
	45,
	23,
	47,
	24,
	49,
	25,
	1,
	0,
	11,
	2,
	0,
	82,
	82,
	114,
	114,
	1,
	0,
	92,
	92,
	3,
	0,
	10,
	10,
	13,
	13,
	34,
	34,
	4,
	0,
	47,
	57,
	65,
	90,
	95,
	95,
	97,
	122,
	685,
	0,
	65,
	90,
	95,
	95,
	97,
	122,
	170,
	170,
	181,
	181,
	186,
	186,
	192,
	214,
	216,
	246,
	248,
	705,
	710,
	721,
	736,
	740,
	748,
	748,
	750,
	750,
	880,
	884,
	886,
	887,
	891,
	893,
	895,
	895,
	902,
	902,
	904,
	906,
	908,
	908,
	910,
	929,
	931,
	1013,
	1015,
	1153,
	1162,
	1327,
	1329,
	1366,
	1369,
	1369,
	1376,
	1416,
	1488,
	1514,
	1519,
	1522,
	1568,
	1610,
	1646,
	1647,
	1649,
	1747,
	1749,
	1749,
	1765,
	1766,
	1774,
	1775,
	1786,
	1788,
	1791,
	1791,
	1808,
	1808,
	1810,
	1839,
	1869,
	1957,
	1969,
	1969,
	1994,
	2026,
	2036,
	2037,
	2042,
	2042,
	2048,
	2069,
	2074,
	2074,
	2084,
	2084,
	2088,
	2088,
	2112,
	2136,
	2144,
	2154,
	2160,
	2183,
	2185,
	2190,
	2208,
	2249,
	2308,
	2361,
	2365,
	2365,
	2384,
	2384,
	2392,
	2401,
	2417,
	2432,
	2437,
	2444,
	2447,
	2448,
	2451,
	2472,
	2474,
	2480,
	2482,
	2482,
	2486,
	2489,
	2493,
	2493,
	2510,
	2510,
	2524,
	2525,
	2527,
	2529,
	2544,
	2545,
	2556,
	2556,
	2565,
	2570,
	2575,
	2576,
	2579,
	2600,
	2602,
	2608,
	2610,
	2611,
	2613,
	2614,
	2616,
	2617,
	2649,
	2652,
	2654,
	2654,
	2674,
	2676,
	2693,
	2701,
	2703,
	2705,
	2707,
	2728,
	2730,
	2736,
	2738,
	2739,
	2741,
	2745,
	2749,
	2749,
	2768,
	2768,
	2784,
	2785,
	2809,
	2809,
	2821,
	2828,
	2831,
	2832,
	2835,
	2856,
	2858,
	2864,
	2866,
	2867,
	2869,
	2873,
	2877,
	2877,
	2908,
	2909,
	2911,
	2913,
	2929,
	2929,
	2947,
	2947,
	2949,
	2954,
	2958,
	2960,
	2962,
	2965,
	2969,
	2970,
	2972,
	2972,
	2974,
	2975,
	2979,
	2980,
	2984,
	2986,
	2990,
	3001,
	3024,
	3024,
	3077,
	3084,
	3086,
	3088,
	3090,
	3112,
	3114,
	3129,
	3133,
	3133,
	3160,
	3162,
	3165,
	3165,
	3168,
	3169,
	3200,
	3200,
	3205,
	3212,
	3214,
	3216,
	3218,
	3240,
	3242,
	3251,
	3253,
	3257,
	3261,
	3261,
	3293,
	3294,
	3296,
	3297,
	3313,
	3314,
	3332,
	3340,
	3342,
	3344,
	3346,
	3386,
	3389,
	3389,
	3406,
	3406,
	3412,
	3414,
	3423,
	3425,
	3450,
	3455,
	3461,
	3478,
	3482,
	3505,
	3507,
	3515,
	3517,
	3517,
	3520,
	3526,
	3585,
	3632,
	3634,
	3634,
	3648,
	3654,
	3713,
	3714,
	3716,
	3716,
	3718,
	3722,
	3724,
	3747,
	3749,
	3749,
	3751,
	3760,
	3762,
	3762,
	3773,
	3773,
	3776,
	3780,
	3782,
	3782,
	3804,
	3807,
	3840,
	3840,
	3904,
	3911,
	3913,
	3948,
	3976,
	3980,
	4096,
	4138,
	4159,
	4159,
	4176,
	4181,
	4186,
	4189,
	4193,
	4193,
	4197,
	4198,
	4206,
	4208,
	4213,
	4225,
	4238,
	4238,
	4256,
	4293,
	4295,
	4295,
	4301,
	4301,
	4304,
	4346,
	4348,
	4680,
	4682,
	4685,
	4688,
	4694,
	4696,
	4696,
	4698,
	4701,
	4704,
	4744,
	4746,
	4749,
	4752,
	4784,
	4786,
	4789,
	4792,
	4798,
	4800,
	4800,
	4802,
	4805,
	4808,
	4822,
	4824,
	4880,
	4882,
	4885,
	4888,
	4954,
	4992,
	5007,
	5024,
	5109,
	5112,
	5117,
	5121,
	5740,
	5743,
	5759,
	5761,
	5786,
	5792,
	5866,
	5870,
	5880,
	5888,
	5905,
	5919,
	5937,
	5952,
	5969,
	5984,
	5996,
	5998,
	6e3,
	6016,
	6067,
	6103,
	6103,
	6108,
	6108,
	6176,
	6264,
	6272,
	6312,
	6314,
	6314,
	6320,
	6389,
	6400,
	6430,
	6480,
	6509,
	6512,
	6516,
	6528,
	6571,
	6576,
	6601,
	6656,
	6678,
	6688,
	6740,
	6823,
	6823,
	6917,
	6963,
	6981,
	6988,
	7043,
	7072,
	7086,
	7087,
	7098,
	7141,
	7168,
	7203,
	7245,
	7247,
	7258,
	7293,
	7296,
	7306,
	7312,
	7354,
	7357,
	7359,
	7401,
	7404,
	7406,
	7411,
	7413,
	7414,
	7418,
	7418,
	7424,
	7615,
	7680,
	7957,
	7960,
	7965,
	7968,
	8005,
	8008,
	8013,
	8016,
	8023,
	8025,
	8025,
	8027,
	8027,
	8029,
	8029,
	8031,
	8061,
	8064,
	8116,
	8118,
	8124,
	8126,
	8126,
	8130,
	8132,
	8134,
	8140,
	8144,
	8147,
	8150,
	8155,
	8160,
	8172,
	8178,
	8180,
	8182,
	8188,
	8305,
	8305,
	8319,
	8319,
	8336,
	8348,
	8450,
	8450,
	8455,
	8455,
	8458,
	8467,
	8469,
	8469,
	8472,
	8477,
	8484,
	8484,
	8486,
	8486,
	8488,
	8488,
	8490,
	8505,
	8508,
	8511,
	8517,
	8521,
	8526,
	8526,
	8544,
	8584,
	11264,
	11492,
	11499,
	11502,
	11506,
	11507,
	11520,
	11557,
	11559,
	11559,
	11565,
	11565,
	11568,
	11623,
	11631,
	11631,
	11648,
	11670,
	11680,
	11686,
	11688,
	11694,
	11696,
	11702,
	11704,
	11710,
	11712,
	11718,
	11720,
	11726,
	11728,
	11734,
	11736,
	11742,
	12293,
	12295,
	12321,
	12329,
	12337,
	12341,
	12344,
	12348,
	12353,
	12438,
	12445,
	12447,
	12449,
	12538,
	12540,
	12543,
	12549,
	12591,
	12593,
	12686,
	12704,
	12735,
	12784,
	12799,
	13312,
	19903,
	19968,
	42124,
	42192,
	42237,
	42240,
	42508,
	42512,
	42527,
	42538,
	42539,
	42560,
	42606,
	42623,
	42653,
	42656,
	42735,
	42775,
	42783,
	42786,
	42888,
	42891,
	42957,
	42960,
	42961,
	42963,
	42963,
	42965,
	42972,
	42994,
	43009,
	43011,
	43013,
	43015,
	43018,
	43020,
	43042,
	43072,
	43123,
	43138,
	43187,
	43250,
	43255,
	43259,
	43259,
	43261,
	43262,
	43274,
	43301,
	43312,
	43334,
	43360,
	43388,
	43396,
	43442,
	43471,
	43471,
	43488,
	43492,
	43494,
	43503,
	43514,
	43518,
	43520,
	43560,
	43584,
	43586,
	43588,
	43595,
	43616,
	43638,
	43642,
	43642,
	43646,
	43695,
	43697,
	43697,
	43701,
	43702,
	43705,
	43709,
	43712,
	43712,
	43714,
	43714,
	43739,
	43741,
	43744,
	43754,
	43762,
	43764,
	43777,
	43782,
	43785,
	43790,
	43793,
	43798,
	43808,
	43814,
	43816,
	43822,
	43824,
	43866,
	43868,
	43881,
	43888,
	44002,
	44032,
	55203,
	55216,
	55238,
	55243,
	55291,
	63744,
	64109,
	64112,
	64217,
	64256,
	64262,
	64275,
	64279,
	64285,
	64285,
	64287,
	64296,
	64298,
	64310,
	64312,
	64316,
	64318,
	64318,
	64320,
	64321,
	64323,
	64324,
	64326,
	64433,
	64467,
	64605,
	64612,
	64829,
	64848,
	64911,
	64914,
	64967,
	65008,
	65017,
	65137,
	65137,
	65139,
	65139,
	65143,
	65143,
	65145,
	65145,
	65147,
	65147,
	65149,
	65149,
	65151,
	65276,
	65313,
	65338,
	65345,
	65370,
	65382,
	65437,
	65440,
	65470,
	65474,
	65479,
	65482,
	65487,
	65490,
	65495,
	65498,
	65500,
	65536,
	65547,
	65549,
	65574,
	65576,
	65594,
	65596,
	65597,
	65599,
	65613,
	65616,
	65629,
	65664,
	65786,
	65856,
	65908,
	66176,
	66204,
	66208,
	66256,
	66304,
	66335,
	66349,
	66378,
	66384,
	66421,
	66432,
	66461,
	66464,
	66499,
	66504,
	66511,
	66513,
	66517,
	66560,
	66717,
	66736,
	66771,
	66776,
	66811,
	66816,
	66855,
	66864,
	66915,
	66928,
	66938,
	66940,
	66954,
	66956,
	66962,
	66964,
	66965,
	66967,
	66977,
	66979,
	66993,
	66995,
	67001,
	67003,
	67004,
	67008,
	67059,
	67072,
	67382,
	67392,
	67413,
	67424,
	67431,
	67456,
	67461,
	67463,
	67504,
	67506,
	67514,
	67584,
	67589,
	67592,
	67592,
	67594,
	67637,
	67639,
	67640,
	67644,
	67644,
	67647,
	67669,
	67680,
	67702,
	67712,
	67742,
	67808,
	67826,
	67828,
	67829,
	67840,
	67861,
	67872,
	67897,
	67968,
	68023,
	68030,
	68031,
	68096,
	68096,
	68112,
	68115,
	68117,
	68119,
	68121,
	68149,
	68192,
	68220,
	68224,
	68252,
	68288,
	68295,
	68297,
	68324,
	68352,
	68405,
	68416,
	68437,
	68448,
	68466,
	68480,
	68497,
	68608,
	68680,
	68736,
	68786,
	68800,
	68850,
	68864,
	68899,
	68938,
	68965,
	68975,
	68997,
	69248,
	69289,
	69296,
	69297,
	69314,
	69316,
	69376,
	69404,
	69415,
	69415,
	69424,
	69445,
	69488,
	69505,
	69552,
	69572,
	69600,
	69622,
	69635,
	69687,
	69745,
	69746,
	69749,
	69749,
	69763,
	69807,
	69840,
	69864,
	69891,
	69926,
	69956,
	69956,
	69959,
	69959,
	69968,
	70002,
	70006,
	70006,
	70019,
	70066,
	70081,
	70084,
	70106,
	70106,
	70108,
	70108,
	70144,
	70161,
	70163,
	70187,
	70207,
	70208,
	70272,
	70278,
	70280,
	70280,
	70282,
	70285,
	70287,
	70301,
	70303,
	70312,
	70320,
	70366,
	70405,
	70412,
	70415,
	70416,
	70419,
	70440,
	70442,
	70448,
	70450,
	70451,
	70453,
	70457,
	70461,
	70461,
	70480,
	70480,
	70493,
	70497,
	70528,
	70537,
	70539,
	70539,
	70542,
	70542,
	70544,
	70581,
	70583,
	70583,
	70609,
	70609,
	70611,
	70611,
	70656,
	70708,
	70727,
	70730,
	70751,
	70753,
	70784,
	70831,
	70852,
	70853,
	70855,
	70855,
	71040,
	71086,
	71128,
	71131,
	71168,
	71215,
	71236,
	71236,
	71296,
	71338,
	71352,
	71352,
	71424,
	71450,
	71488,
	71494,
	71680,
	71723,
	71840,
	71903,
	71935,
	71942,
	71945,
	71945,
	71948,
	71955,
	71957,
	71958,
	71960,
	71983,
	71999,
	71999,
	72001,
	72001,
	72096,
	72103,
	72106,
	72144,
	72161,
	72161,
	72163,
	72163,
	72192,
	72192,
	72203,
	72242,
	72250,
	72250,
	72272,
	72272,
	72284,
	72329,
	72349,
	72349,
	72368,
	72440,
	72640,
	72672,
	72704,
	72712,
	72714,
	72750,
	72768,
	72768,
	72818,
	72847,
	72960,
	72966,
	72968,
	72969,
	72971,
	73008,
	73030,
	73030,
	73056,
	73061,
	73063,
	73064,
	73066,
	73097,
	73112,
	73112,
	73440,
	73458,
	73474,
	73474,
	73476,
	73488,
	73490,
	73523,
	73648,
	73648,
	73728,
	74649,
	74752,
	74862,
	74880,
	75075,
	77712,
	77808,
	77824,
	78895,
	78913,
	78918,
	78944,
	82938,
	82944,
	83526,
	90368,
	90397,
	92160,
	92728,
	92736,
	92766,
	92784,
	92862,
	92880,
	92909,
	92928,
	92975,
	92992,
	92995,
	93027,
	93047,
	93053,
	93071,
	93504,
	93548,
	93760,
	93823,
	93952,
	94026,
	94032,
	94032,
	94099,
	94111,
	94176,
	94177,
	94179,
	94179,
	94208,
	100343,
	100352,
	101589,
	101631,
	101640,
	110576,
	110579,
	110581,
	110587,
	110589,
	110590,
	110592,
	110882,
	110898,
	110898,
	110928,
	110930,
	110933,
	110933,
	110948,
	110951,
	110960,
	111355,
	113664,
	113770,
	113776,
	113788,
	113792,
	113800,
	113808,
	113817,
	119808,
	119892,
	119894,
	119964,
	119966,
	119967,
	119970,
	119970,
	119973,
	119974,
	119977,
	119980,
	119982,
	119993,
	119995,
	119995,
	119997,
	120003,
	120005,
	120069,
	120071,
	120074,
	120077,
	120084,
	120086,
	120092,
	120094,
	120121,
	120123,
	120126,
	120128,
	120132,
	120134,
	120134,
	120138,
	120144,
	120146,
	120485,
	120488,
	120512,
	120514,
	120538,
	120540,
	120570,
	120572,
	120596,
	120598,
	120628,
	120630,
	120654,
	120656,
	120686,
	120688,
	120712,
	120714,
	120744,
	120746,
	120770,
	120772,
	120779,
	122624,
	122654,
	122661,
	122666,
	122928,
	122989,
	123136,
	123180,
	123191,
	123197,
	123214,
	123214,
	123536,
	123565,
	123584,
	123627,
	124112,
	124139,
	124368,
	124397,
	124400,
	124400,
	124896,
	124902,
	124904,
	124907,
	124909,
	124910,
	124912,
	124926,
	124928,
	125124,
	125184,
	125251,
	125259,
	125259,
	126464,
	126467,
	126469,
	126495,
	126497,
	126498,
	126500,
	126500,
	126503,
	126503,
	126505,
	126514,
	126516,
	126519,
	126521,
	126521,
	126523,
	126523,
	126530,
	126530,
	126535,
	126535,
	126537,
	126537,
	126539,
	126539,
	126541,
	126543,
	126545,
	126546,
	126548,
	126548,
	126551,
	126551,
	126553,
	126553,
	126555,
	126555,
	126557,
	126557,
	126559,
	126559,
	126561,
	126562,
	126564,
	126564,
	126567,
	126570,
	126572,
	126578,
	126580,
	126583,
	126585,
	126588,
	126590,
	126590,
	126592,
	126601,
	126603,
	126619,
	126625,
	126627,
	126629,
	126633,
	126635,
	126651,
	131072,
	173791,
	173824,
	177977,
	177984,
	178205,
	178208,
	183969,
	183984,
	191456,
	191472,
	192093,
	194560,
	195101,
	196608,
	201546,
	201552,
	205743,
	800,
	0,
	48,
	57,
	65,
	90,
	95,
	95,
	97,
	122,
	170,
	170,
	181,
	181,
	183,
	183,
	186,
	186,
	192,
	214,
	216,
	246,
	248,
	705,
	710,
	721,
	736,
	740,
	748,
	748,
	750,
	750,
	768,
	884,
	886,
	887,
	891,
	893,
	895,
	895,
	902,
	906,
	908,
	908,
	910,
	929,
	931,
	1013,
	1015,
	1153,
	1155,
	1159,
	1162,
	1327,
	1329,
	1366,
	1369,
	1369,
	1376,
	1416,
	1425,
	1469,
	1471,
	1471,
	1473,
	1474,
	1476,
	1477,
	1479,
	1479,
	1488,
	1514,
	1519,
	1522,
	1552,
	1562,
	1568,
	1641,
	1646,
	1747,
	1749,
	1756,
	1759,
	1768,
	1770,
	1788,
	1791,
	1791,
	1808,
	1866,
	1869,
	1969,
	1984,
	2037,
	2042,
	2042,
	2045,
	2045,
	2048,
	2093,
	2112,
	2139,
	2144,
	2154,
	2160,
	2183,
	2185,
	2190,
	2199,
	2273,
	2275,
	2403,
	2406,
	2415,
	2417,
	2435,
	2437,
	2444,
	2447,
	2448,
	2451,
	2472,
	2474,
	2480,
	2482,
	2482,
	2486,
	2489,
	2492,
	2500,
	2503,
	2504,
	2507,
	2510,
	2519,
	2519,
	2524,
	2525,
	2527,
	2531,
	2534,
	2545,
	2556,
	2556,
	2558,
	2558,
	2561,
	2563,
	2565,
	2570,
	2575,
	2576,
	2579,
	2600,
	2602,
	2608,
	2610,
	2611,
	2613,
	2614,
	2616,
	2617,
	2620,
	2620,
	2622,
	2626,
	2631,
	2632,
	2635,
	2637,
	2641,
	2641,
	2649,
	2652,
	2654,
	2654,
	2662,
	2677,
	2689,
	2691,
	2693,
	2701,
	2703,
	2705,
	2707,
	2728,
	2730,
	2736,
	2738,
	2739,
	2741,
	2745,
	2748,
	2757,
	2759,
	2761,
	2763,
	2765,
	2768,
	2768,
	2784,
	2787,
	2790,
	2799,
	2809,
	2815,
	2817,
	2819,
	2821,
	2828,
	2831,
	2832,
	2835,
	2856,
	2858,
	2864,
	2866,
	2867,
	2869,
	2873,
	2876,
	2884,
	2887,
	2888,
	2891,
	2893,
	2901,
	2903,
	2908,
	2909,
	2911,
	2915,
	2918,
	2927,
	2929,
	2929,
	2946,
	2947,
	2949,
	2954,
	2958,
	2960,
	2962,
	2965,
	2969,
	2970,
	2972,
	2972,
	2974,
	2975,
	2979,
	2980,
	2984,
	2986,
	2990,
	3001,
	3006,
	3010,
	3014,
	3016,
	3018,
	3021,
	3024,
	3024,
	3031,
	3031,
	3046,
	3055,
	3072,
	3084,
	3086,
	3088,
	3090,
	3112,
	3114,
	3129,
	3132,
	3140,
	3142,
	3144,
	3146,
	3149,
	3157,
	3158,
	3160,
	3162,
	3165,
	3165,
	3168,
	3171,
	3174,
	3183,
	3200,
	3203,
	3205,
	3212,
	3214,
	3216,
	3218,
	3240,
	3242,
	3251,
	3253,
	3257,
	3260,
	3268,
	3270,
	3272,
	3274,
	3277,
	3285,
	3286,
	3293,
	3294,
	3296,
	3299,
	3302,
	3311,
	3313,
	3315,
	3328,
	3340,
	3342,
	3344,
	3346,
	3396,
	3398,
	3400,
	3402,
	3406,
	3412,
	3415,
	3423,
	3427,
	3430,
	3439,
	3450,
	3455,
	3457,
	3459,
	3461,
	3478,
	3482,
	3505,
	3507,
	3515,
	3517,
	3517,
	3520,
	3526,
	3530,
	3530,
	3535,
	3540,
	3542,
	3542,
	3544,
	3551,
	3558,
	3567,
	3570,
	3571,
	3585,
	3642,
	3648,
	3662,
	3664,
	3673,
	3713,
	3714,
	3716,
	3716,
	3718,
	3722,
	3724,
	3747,
	3749,
	3749,
	3751,
	3773,
	3776,
	3780,
	3782,
	3782,
	3784,
	3790,
	3792,
	3801,
	3804,
	3807,
	3840,
	3840,
	3864,
	3865,
	3872,
	3881,
	3893,
	3893,
	3895,
	3895,
	3897,
	3897,
	3902,
	3911,
	3913,
	3948,
	3953,
	3972,
	3974,
	3991,
	3993,
	4028,
	4038,
	4038,
	4096,
	4169,
	4176,
	4253,
	4256,
	4293,
	4295,
	4295,
	4301,
	4301,
	4304,
	4346,
	4348,
	4680,
	4682,
	4685,
	4688,
	4694,
	4696,
	4696,
	4698,
	4701,
	4704,
	4744,
	4746,
	4749,
	4752,
	4784,
	4786,
	4789,
	4792,
	4798,
	4800,
	4800,
	4802,
	4805,
	4808,
	4822,
	4824,
	4880,
	4882,
	4885,
	4888,
	4954,
	4957,
	4959,
	4969,
	4977,
	4992,
	5007,
	5024,
	5109,
	5112,
	5117,
	5121,
	5740,
	5743,
	5759,
	5761,
	5786,
	5792,
	5866,
	5870,
	5880,
	5888,
	5909,
	5919,
	5940,
	5952,
	5971,
	5984,
	5996,
	5998,
	6e3,
	6002,
	6003,
	6016,
	6099,
	6103,
	6103,
	6108,
	6109,
	6112,
	6121,
	6155,
	6157,
	6159,
	6169,
	6176,
	6264,
	6272,
	6314,
	6320,
	6389,
	6400,
	6430,
	6432,
	6443,
	6448,
	6459,
	6470,
	6509,
	6512,
	6516,
	6528,
	6571,
	6576,
	6601,
	6608,
	6618,
	6656,
	6683,
	6688,
	6750,
	6752,
	6780,
	6783,
	6793,
	6800,
	6809,
	6823,
	6823,
	6832,
	6845,
	6847,
	6862,
	6912,
	6988,
	6992,
	7001,
	7019,
	7027,
	7040,
	7155,
	7168,
	7223,
	7232,
	7241,
	7245,
	7293,
	7296,
	7306,
	7312,
	7354,
	7357,
	7359,
	7376,
	7378,
	7380,
	7418,
	7424,
	7957,
	7960,
	7965,
	7968,
	8005,
	8008,
	8013,
	8016,
	8023,
	8025,
	8025,
	8027,
	8027,
	8029,
	8029,
	8031,
	8061,
	8064,
	8116,
	8118,
	8124,
	8126,
	8126,
	8130,
	8132,
	8134,
	8140,
	8144,
	8147,
	8150,
	8155,
	8160,
	8172,
	8178,
	8180,
	8182,
	8188,
	8204,
	8205,
	8255,
	8256,
	8276,
	8276,
	8305,
	8305,
	8319,
	8319,
	8336,
	8348,
	8400,
	8412,
	8417,
	8417,
	8421,
	8432,
	8450,
	8450,
	8455,
	8455,
	8458,
	8467,
	8469,
	8469,
	8472,
	8477,
	8484,
	8484,
	8486,
	8486,
	8488,
	8488,
	8490,
	8505,
	8508,
	8511,
	8517,
	8521,
	8526,
	8526,
	8544,
	8584,
	11264,
	11492,
	11499,
	11507,
	11520,
	11557,
	11559,
	11559,
	11565,
	11565,
	11568,
	11623,
	11631,
	11631,
	11647,
	11670,
	11680,
	11686,
	11688,
	11694,
	11696,
	11702,
	11704,
	11710,
	11712,
	11718,
	11720,
	11726,
	11728,
	11734,
	11736,
	11742,
	11744,
	11775,
	12293,
	12295,
	12321,
	12335,
	12337,
	12341,
	12344,
	12348,
	12353,
	12438,
	12441,
	12442,
	12445,
	12447,
	12449,
	12543,
	12549,
	12591,
	12593,
	12686,
	12704,
	12735,
	12784,
	12799,
	13312,
	19903,
	19968,
	42124,
	42192,
	42237,
	42240,
	42508,
	42512,
	42539,
	42560,
	42607,
	42612,
	42621,
	42623,
	42737,
	42775,
	42783,
	42786,
	42888,
	42891,
	42957,
	42960,
	42961,
	42963,
	42963,
	42965,
	42972,
	42994,
	43047,
	43052,
	43052,
	43072,
	43123,
	43136,
	43205,
	43216,
	43225,
	43232,
	43255,
	43259,
	43259,
	43261,
	43309,
	43312,
	43347,
	43360,
	43388,
	43392,
	43456,
	43471,
	43481,
	43488,
	43518,
	43520,
	43574,
	43584,
	43597,
	43600,
	43609,
	43616,
	43638,
	43642,
	43714,
	43739,
	43741,
	43744,
	43759,
	43762,
	43766,
	43777,
	43782,
	43785,
	43790,
	43793,
	43798,
	43808,
	43814,
	43816,
	43822,
	43824,
	43866,
	43868,
	43881,
	43888,
	44010,
	44012,
	44013,
	44016,
	44025,
	44032,
	55203,
	55216,
	55238,
	55243,
	55291,
	63744,
	64109,
	64112,
	64217,
	64256,
	64262,
	64275,
	64279,
	64285,
	64296,
	64298,
	64310,
	64312,
	64316,
	64318,
	64318,
	64320,
	64321,
	64323,
	64324,
	64326,
	64433,
	64467,
	64605,
	64612,
	64829,
	64848,
	64911,
	64914,
	64967,
	65008,
	65017,
	65024,
	65039,
	65056,
	65071,
	65075,
	65076,
	65101,
	65103,
	65137,
	65137,
	65139,
	65139,
	65143,
	65143,
	65145,
	65145,
	65147,
	65147,
	65149,
	65149,
	65151,
	65276,
	65296,
	65305,
	65313,
	65338,
	65343,
	65343,
	65345,
	65370,
	65381,
	65470,
	65474,
	65479,
	65482,
	65487,
	65490,
	65495,
	65498,
	65500,
	65536,
	65547,
	65549,
	65574,
	65576,
	65594,
	65596,
	65597,
	65599,
	65613,
	65616,
	65629,
	65664,
	65786,
	65856,
	65908,
	66045,
	66045,
	66176,
	66204,
	66208,
	66256,
	66272,
	66272,
	66304,
	66335,
	66349,
	66378,
	66384,
	66426,
	66432,
	66461,
	66464,
	66499,
	66504,
	66511,
	66513,
	66517,
	66560,
	66717,
	66720,
	66729,
	66736,
	66771,
	66776,
	66811,
	66816,
	66855,
	66864,
	66915,
	66928,
	66938,
	66940,
	66954,
	66956,
	66962,
	66964,
	66965,
	66967,
	66977,
	66979,
	66993,
	66995,
	67001,
	67003,
	67004,
	67008,
	67059,
	67072,
	67382,
	67392,
	67413,
	67424,
	67431,
	67456,
	67461,
	67463,
	67504,
	67506,
	67514,
	67584,
	67589,
	67592,
	67592,
	67594,
	67637,
	67639,
	67640,
	67644,
	67644,
	67647,
	67669,
	67680,
	67702,
	67712,
	67742,
	67808,
	67826,
	67828,
	67829,
	67840,
	67861,
	67872,
	67897,
	67968,
	68023,
	68030,
	68031,
	68096,
	68099,
	68101,
	68102,
	68108,
	68115,
	68117,
	68119,
	68121,
	68149,
	68152,
	68154,
	68159,
	68159,
	68192,
	68220,
	68224,
	68252,
	68288,
	68295,
	68297,
	68326,
	68352,
	68405,
	68416,
	68437,
	68448,
	68466,
	68480,
	68497,
	68608,
	68680,
	68736,
	68786,
	68800,
	68850,
	68864,
	68903,
	68912,
	68921,
	68928,
	68965,
	68969,
	68973,
	68975,
	68997,
	69248,
	69289,
	69291,
	69292,
	69296,
	69297,
	69314,
	69316,
	69372,
	69404,
	69415,
	69415,
	69424,
	69456,
	69488,
	69509,
	69552,
	69572,
	69600,
	69622,
	69632,
	69702,
	69734,
	69749,
	69759,
	69818,
	69826,
	69826,
	69840,
	69864,
	69872,
	69881,
	69888,
	69940,
	69942,
	69951,
	69956,
	69959,
	69968,
	70003,
	70006,
	70006,
	70016,
	70084,
	70089,
	70092,
	70094,
	70106,
	70108,
	70108,
	70144,
	70161,
	70163,
	70199,
	70206,
	70209,
	70272,
	70278,
	70280,
	70280,
	70282,
	70285,
	70287,
	70301,
	70303,
	70312,
	70320,
	70378,
	70384,
	70393,
	70400,
	70403,
	70405,
	70412,
	70415,
	70416,
	70419,
	70440,
	70442,
	70448,
	70450,
	70451,
	70453,
	70457,
	70459,
	70468,
	70471,
	70472,
	70475,
	70477,
	70480,
	70480,
	70487,
	70487,
	70493,
	70499,
	70502,
	70508,
	70512,
	70516,
	70528,
	70537,
	70539,
	70539,
	70542,
	70542,
	70544,
	70581,
	70583,
	70592,
	70594,
	70594,
	70597,
	70597,
	70599,
	70602,
	70604,
	70611,
	70625,
	70626,
	70656,
	70730,
	70736,
	70745,
	70750,
	70753,
	70784,
	70853,
	70855,
	70855,
	70864,
	70873,
	71040,
	71093,
	71096,
	71104,
	71128,
	71133,
	71168,
	71232,
	71236,
	71236,
	71248,
	71257,
	71296,
	71352,
	71360,
	71369,
	71376,
	71395,
	71424,
	71450,
	71453,
	71467,
	71472,
	71481,
	71488,
	71494,
	71680,
	71738,
	71840,
	71913,
	71935,
	71942,
	71945,
	71945,
	71948,
	71955,
	71957,
	71958,
	71960,
	71989,
	71991,
	71992,
	71995,
	72003,
	72016,
	72025,
	72096,
	72103,
	72106,
	72151,
	72154,
	72161,
	72163,
	72164,
	72192,
	72254,
	72263,
	72263,
	72272,
	72345,
	72349,
	72349,
	72368,
	72440,
	72640,
	72672,
	72688,
	72697,
	72704,
	72712,
	72714,
	72758,
	72760,
	72768,
	72784,
	72793,
	72818,
	72847,
	72850,
	72871,
	72873,
	72886,
	72960,
	72966,
	72968,
	72969,
	72971,
	73014,
	73018,
	73018,
	73020,
	73021,
	73023,
	73031,
	73040,
	73049,
	73056,
	73061,
	73063,
	73064,
	73066,
	73102,
	73104,
	73105,
	73107,
	73112,
	73120,
	73129,
	73440,
	73462,
	73472,
	73488,
	73490,
	73530,
	73534,
	73538,
	73552,
	73562,
	73648,
	73648,
	73728,
	74649,
	74752,
	74862,
	74880,
	75075,
	77712,
	77808,
	77824,
	78895,
	78912,
	78933,
	78944,
	82938,
	82944,
	83526,
	90368,
	90425,
	92160,
	92728,
	92736,
	92766,
	92768,
	92777,
	92784,
	92862,
	92864,
	92873,
	92880,
	92909,
	92912,
	92916,
	92928,
	92982,
	92992,
	92995,
	93008,
	93017,
	93027,
	93047,
	93053,
	93071,
	93504,
	93548,
	93552,
	93561,
	93760,
	93823,
	93952,
	94026,
	94031,
	94087,
	94095,
	94111,
	94176,
	94177,
	94179,
	94180,
	94192,
	94193,
	94208,
	100343,
	100352,
	101589,
	101631,
	101640,
	110576,
	110579,
	110581,
	110587,
	110589,
	110590,
	110592,
	110882,
	110898,
	110898,
	110928,
	110930,
	110933,
	110933,
	110948,
	110951,
	110960,
	111355,
	113664,
	113770,
	113776,
	113788,
	113792,
	113800,
	113808,
	113817,
	113821,
	113822,
	118e3,
	118009,
	118528,
	118573,
	118576,
	118598,
	119141,
	119145,
	119149,
	119154,
	119163,
	119170,
	119173,
	119179,
	119210,
	119213,
	119362,
	119364,
	119808,
	119892,
	119894,
	119964,
	119966,
	119967,
	119970,
	119970,
	119973,
	119974,
	119977,
	119980,
	119982,
	119993,
	119995,
	119995,
	119997,
	120003,
	120005,
	120069,
	120071,
	120074,
	120077,
	120084,
	120086,
	120092,
	120094,
	120121,
	120123,
	120126,
	120128,
	120132,
	120134,
	120134,
	120138,
	120144,
	120146,
	120485,
	120488,
	120512,
	120514,
	120538,
	120540,
	120570,
	120572,
	120596,
	120598,
	120628,
	120630,
	120654,
	120656,
	120686,
	120688,
	120712,
	120714,
	120744,
	120746,
	120770,
	120772,
	120779,
	120782,
	120831,
	121344,
	121398,
	121403,
	121452,
	121461,
	121461,
	121476,
	121476,
	121499,
	121503,
	121505,
	121519,
	122624,
	122654,
	122661,
	122666,
	122880,
	122886,
	122888,
	122904,
	122907,
	122913,
	122915,
	122916,
	122918,
	122922,
	122928,
	122989,
	123023,
	123023,
	123136,
	123180,
	123184,
	123197,
	123200,
	123209,
	123214,
	123214,
	123536,
	123566,
	123584,
	123641,
	124112,
	124153,
	124368,
	124410,
	124896,
	124902,
	124904,
	124907,
	124909,
	124910,
	124912,
	124926,
	124928,
	125124,
	125136,
	125142,
	125184,
	125259,
	125264,
	125273,
	126464,
	126467,
	126469,
	126495,
	126497,
	126498,
	126500,
	126500,
	126503,
	126503,
	126505,
	126514,
	126516,
	126519,
	126521,
	126521,
	126523,
	126523,
	126530,
	126530,
	126535,
	126535,
	126537,
	126537,
	126539,
	126539,
	126541,
	126543,
	126545,
	126546,
	126548,
	126548,
	126551,
	126551,
	126553,
	126553,
	126555,
	126555,
	126557,
	126557,
	126559,
	126559,
	126561,
	126562,
	126564,
	126564,
	126567,
	126570,
	126572,
	126578,
	126580,
	126583,
	126585,
	126588,
	126590,
	126590,
	126592,
	126601,
	126603,
	126619,
	126625,
	126627,
	126629,
	126633,
	126635,
	126651,
	130032,
	130041,
	131072,
	173791,
	173824,
	177977,
	177984,
	178205,
	178208,
	183969,
	183984,
	191456,
	191472,
	192093,
	194560,
	195101,
	196608,
	201546,
	201552,
	205743,
	917760,
	917999,
	2,
	0,
	43,
	43,
	45,
	45,
	1,
	0,
	48,
	57,
	2,
	0,
	69,
	69,
	101,
	101,
	2,
	0,
	10,
	10,
	13,
	13,
	3,
	0,
	9,
	10,
	13,
	13,
	32,
	32,
	266,
	0,
	1,
	1,
	0,
	0,
	0,
	0,
	3,
	1,
	0,
	0,
	0,
	0,
	5,
	1,
	0,
	0,
	0,
	0,
	7,
	1,
	0,
	0,
	0,
	0,
	9,
	1,
	0,
	0,
	0,
	0,
	11,
	1,
	0,
	0,
	0,
	0,
	13,
	1,
	0,
	0,
	0,
	0,
	15,
	1,
	0,
	0,
	0,
	0,
	17,
	1,
	0,
	0,
	0,
	0,
	19,
	1,
	0,
	0,
	0,
	0,
	21,
	1,
	0,
	0,
	0,
	0,
	23,
	1,
	0,
	0,
	0,
	0,
	25,
	1,
	0,
	0,
	0,
	0,
	27,
	1,
	0,
	0,
	0,
	0,
	29,
	1,
	0,
	0,
	0,
	0,
	31,
	1,
	0,
	0,
	0,
	0,
	33,
	1,
	0,
	0,
	0,
	0,
	35,
	1,
	0,
	0,
	0,
	0,
	37,
	1,
	0,
	0,
	0,
	0,
	39,
	1,
	0,
	0,
	0,
	0,
	41,
	1,
	0,
	0,
	0,
	0,
	43,
	1,
	0,
	0,
	0,
	0,
	45,
	1,
	0,
	0,
	0,
	0,
	47,
	1,
	0,
	0,
	0,
	0,
	49,
	1,
	0,
	0,
	0,
	1,
	51,
	1,
	0,
	0,
	0,
	3,
	53,
	1,
	0,
	0,
	0,
	5,
	55,
	1,
	0,
	0,
	0,
	7,
	57,
	1,
	0,
	0,
	0,
	9,
	59,
	1,
	0,
	0,
	0,
	11,
	61,
	1,
	0,
	0,
	0,
	13,
	63,
	1,
	0,
	0,
	0,
	15,
	65,
	1,
	0,
	0,
	0,
	17,
	67,
	1,
	0,
	0,
	0,
	19,
	69,
	1,
	0,
	0,
	0,
	21,
	71,
	1,
	0,
	0,
	0,
	23,
	76,
	1,
	0,
	0,
	0,
	25,
	91,
	1,
	0,
	0,
	0,
	27,
	107,
	1,
	0,
	0,
	0,
	29,
	117,
	1,
	0,
	0,
	0,
	31,
	128,
	1,
	0,
	0,
	0,
	33,
	135,
	1,
	0,
	0,
	0,
	35,
	144,
	1,
	0,
	0,
	0,
	37,
	188,
	1,
	0,
	0,
	0,
	39,
	190,
	1,
	0,
	0,
	0,
	41,
	197,
	1,
	0,
	0,
	0,
	43,
	208,
	1,
	0,
	0,
	0,
	45,
	218,
	1,
	0,
	0,
	0,
	47,
	232,
	1,
	0,
	0,
	0,
	49,
	237,
	1,
	0,
	0,
	0,
	51,
	52,
	5,
	61,
	0,
	0,
	52,
	2,
	1,
	0,
	0,
	0,
	53,
	54,
	5,
	91,
	0,
	0,
	54,
	4,
	1,
	0,
	0,
	0,
	55,
	56,
	5,
	44,
	0,
	0,
	56,
	6,
	1,
	0,
	0,
	0,
	57,
	58,
	5,
	93,
	0,
	0,
	58,
	8,
	1,
	0,
	0,
	0,
	59,
	60,
	5,
	123,
	0,
	0,
	60,
	10,
	1,
	0,
	0,
	0,
	61,
	62,
	5,
	125,
	0,
	0,
	62,
	12,
	1,
	0,
	0,
	0,
	63,
	64,
	5,
	58,
	0,
	0,
	64,
	14,
	1,
	0,
	0,
	0,
	65,
	66,
	5,
	40,
	0,
	0,
	66,
	16,
	1,
	0,
	0,
	0,
	67,
	68,
	5,
	41,
	0,
	0,
	68,
	18,
	1,
	0,
	0,
	0,
	69,
	70,
	5,
	95,
	0,
	0,
	70,
	20,
	1,
	0,
	0,
	0,
	71,
	72,
	5,
	110,
	0,
	0,
	72,
	73,
	5,
	117,
	0,
	0,
	73,
	74,
	5,
	108,
	0,
	0,
	74,
	75,
	5,
	108,
	0,
	0,
	75,
	22,
	1,
	0,
	0,
	0,
	76,
	77,
	7,
	0,
	0,
	0,
	77,
	78,
	5,
	34,
	0,
	0,
	78,
	79,
	5,
	34,
	0,
	0,
	79,
	80,
	5,
	34,
	0,
	0,
	80,
	84,
	1,
	0,
	0,
	0,
	81,
	83,
	9,
	0,
	0,
	0,
	82,
	81,
	1,
	0,
	0,
	0,
	83,
	86,
	1,
	0,
	0,
	0,
	84,
	85,
	1,
	0,
	0,
	0,
	84,
	82,
	1,
	0,
	0,
	0,
	85,
	87,
	1,
	0,
	0,
	0,
	86,
	84,
	1,
	0,
	0,
	0,
	87,
	88,
	5,
	34,
	0,
	0,
	88,
	89,
	5,
	34,
	0,
	0,
	89,
	90,
	5,
	34,
	0,
	0,
	90,
	24,
	1,
	0,
	0,
	0,
	91,
	92,
	5,
	34,
	0,
	0,
	92,
	93,
	5,
	34,
	0,
	0,
	93,
	94,
	5,
	34,
	0,
	0,
	94,
	100,
	1,
	0,
	0,
	0,
	95,
	96,
	5,
	92,
	0,
	0,
	96,
	99,
	9,
	0,
	0,
	0,
	97,
	99,
	8,
	1,
	0,
	0,
	98,
	95,
	1,
	0,
	0,
	0,
	98,
	97,
	1,
	0,
	0,
	0,
	99,
	102,
	1,
	0,
	0,
	0,
	100,
	101,
	1,
	0,
	0,
	0,
	100,
	98,
	1,
	0,
	0,
	0,
	101,
	103,
	1,
	0,
	0,
	0,
	102,
	100,
	1,
	0,
	0,
	0,
	103,
	104,
	5,
	34,
	0,
	0,
	104,
	105,
	5,
	34,
	0,
	0,
	105,
	106,
	5,
	34,
	0,
	0,
	106,
	26,
	1,
	0,
	0,
	0,
	107,
	108,
	7,
	0,
	0,
	0,
	108,
	112,
	5,
	34,
	0,
	0,
	109,
	111,
	8,
	2,
	0,
	0,
	110,
	109,
	1,
	0,
	0,
	0,
	111,
	114,
	1,
	0,
	0,
	0,
	112,
	110,
	1,
	0,
	0,
	0,
	112,
	113,
	1,
	0,
	0,
	0,
	113,
	115,
	1,
	0,
	0,
	0,
	114,
	112,
	1,
	0,
	0,
	0,
	115,
	116,
	5,
	34,
	0,
	0,
	116,
	28,
	1,
	0,
	0,
	0,
	117,
	123,
	5,
	34,
	0,
	0,
	118,
	119,
	5,
	92,
	0,
	0,
	119,
	122,
	9,
	0,
	0,
	0,
	120,
	122,
	8,
	1,
	0,
	0,
	121,
	118,
	1,
	0,
	0,
	0,
	121,
	120,
	1,
	0,
	0,
	0,
	122,
	125,
	1,
	0,
	0,
	0,
	123,
	124,
	1,
	0,
	0,
	0,
	123,
	121,
	1,
	0,
	0,
	0,
	124,
	126,
	1,
	0,
	0,
	0,
	125,
	123,
	1,
	0,
	0,
	0,
	126,
	127,
	5,
	34,
	0,
	0,
	127,
	30,
	1,
	0,
	0,
	0,
	128,
	132,
	5,
	36,
	0,
	0,
	129,
	131,
	7,
	3,
	0,
	0,
	130,
	129,
	1,
	0,
	0,
	0,
	131,
	134,
	1,
	0,
	0,
	0,
	132,
	130,
	1,
	0,
	0,
	0,
	132,
	133,
	1,
	0,
	0,
	0,
	133,
	32,
	1,
	0,
	0,
	0,
	134,
	132,
	1,
	0,
	0,
	0,
	135,
	136,
	5,
	63,
	0,
	0,
	136,
	140,
	7,
	4,
	0,
	0,
	137,
	139,
	7,
	5,
	0,
	0,
	138,
	137,
	1,
	0,
	0,
	0,
	139,
	142,
	1,
	0,
	0,
	0,
	140,
	138,
	1,
	0,
	0,
	0,
	140,
	141,
	1,
	0,
	0,
	0,
	141,
	34,
	1,
	0,
	0,
	0,
	142,
	140,
	1,
	0,
	0,
	0,
	143,
	145,
	7,
	6,
	0,
	0,
	144,
	143,
	1,
	0,
	0,
	0,
	144,
	145,
	1,
	0,
	0,
	0,
	145,
	166,
	1,
	0,
	0,
	0,
	146,
	148,
	7,
	7,
	0,
	0,
	147,
	146,
	1,
	0,
	0,
	0,
	148,
	149,
	1,
	0,
	0,
	0,
	149,
	147,
	1,
	0,
	0,
	0,
	149,
	150,
	1,
	0,
	0,
	0,
	150,
	158,
	1,
	0,
	0,
	0,
	151,
	155,
	5,
	46,
	0,
	0,
	152,
	154,
	7,
	7,
	0,
	0,
	153,
	152,
	1,
	0,
	0,
	0,
	154,
	157,
	1,
	0,
	0,
	0,
	155,
	153,
	1,
	0,
	0,
	0,
	155,
	156,
	1,
	0,
	0,
	0,
	156,
	159,
	1,
	0,
	0,
	0,
	157,
	155,
	1,
	0,
	0,
	0,
	158,
	151,
	1,
	0,
	0,
	0,
	158,
	159,
	1,
	0,
	0,
	0,
	159,
	167,
	1,
	0,
	0,
	0,
	160,
	162,
	5,
	46,
	0,
	0,
	161,
	163,
	7,
	7,
	0,
	0,
	162,
	161,
	1,
	0,
	0,
	0,
	163,
	164,
	1,
	0,
	0,
	0,
	164,
	162,
	1,
	0,
	0,
	0,
	164,
	165,
	1,
	0,
	0,
	0,
	165,
	167,
	1,
	0,
	0,
	0,
	166,
	147,
	1,
	0,
	0,
	0,
	166,
	160,
	1,
	0,
	0,
	0,
	167,
	177,
	1,
	0,
	0,
	0,
	168,
	170,
	7,
	8,
	0,
	0,
	169,
	171,
	7,
	6,
	0,
	0,
	170,
	169,
	1,
	0,
	0,
	0,
	170,
	171,
	1,
	0,
	0,
	0,
	171,
	173,
	1,
	0,
	0,
	0,
	172,
	174,
	7,
	7,
	0,
	0,
	173,
	172,
	1,
	0,
	0,
	0,
	174,
	175,
	1,
	0,
	0,
	0,
	175,
	173,
	1,
	0,
	0,
	0,
	175,
	176,
	1,
	0,
	0,
	0,
	176,
	178,
	1,
	0,
	0,
	0,
	177,
	168,
	1,
	0,
	0,
	0,
	177,
	178,
	1,
	0,
	0,
	0,
	178,
	36,
	1,
	0,
	0,
	0,
	179,
	180,
	5,
	116,
	0,
	0,
	180,
	181,
	5,
	114,
	0,
	0,
	181,
	182,
	5,
	117,
	0,
	0,
	182,
	189,
	5,
	101,
	0,
	0,
	183,
	184,
	5,
	102,
	0,
	0,
	184,
	185,
	5,
	97,
	0,
	0,
	185,
	186,
	5,
	108,
	0,
	0,
	186,
	187,
	5,
	115,
	0,
	0,
	187,
	189,
	5,
	101,
	0,
	0,
	188,
	179,
	1,
	0,
	0,
	0,
	188,
	183,
	1,
	0,
	0,
	0,
	189,
	38,
	1,
	0,
	0,
	0,
	190,
	194,
	7,
	4,
	0,
	0,
	191,
	193,
	7,
	5,
	0,
	0,
	192,
	191,
	1,
	0,
	0,
	0,
	193,
	196,
	1,
	0,
	0,
	0,
	194,
	192,
	1,
	0,
	0,
	0,
	194,
	195,
	1,
	0,
	0,
	0,
	195,
	40,
	1,
	0,
	0,
	0,
	196,
	194,
	1,
	0,
	0,
	0,
	197,
	198,
	5,
	64,
	0,
	0,
	198,
	202,
	7,
	4,
	0,
	0,
	199,
	201,
	7,
	5,
	0,
	0,
	200,
	199,
	1,
	0,
	0,
	0,
	201,
	204,
	1,
	0,
	0,
	0,
	202,
	200,
	1,
	0,
	0,
	0,
	202,
	203,
	1,
	0,
	0,
	0,
	203,
	42,
	1,
	0,
	0,
	0,
	204,
	202,
	1,
	0,
	0,
	0,
	205,
	209,
	5,
	35,
	0,
	0,
	206,
	207,
	5,
	47,
	0,
	0,
	207,
	209,
	5,
	47,
	0,
	0,
	208,
	205,
	1,
	0,
	0,
	0,
	208,
	206,
	1,
	0,
	0,
	0,
	209,
	213,
	1,
	0,
	0,
	0,
	210,
	212,
	8,
	9,
	0,
	0,
	211,
	210,
	1,
	0,
	0,
	0,
	212,
	215,
	1,
	0,
	0,
	0,
	213,
	211,
	1,
	0,
	0,
	0,
	213,
	214,
	1,
	0,
	0,
	0,
	214,
	216,
	1,
	0,
	0,
	0,
	215,
	213,
	1,
	0,
	0,
	0,
	216,
	217,
	6,
	21,
	0,
	0,
	217,
	44,
	1,
	0,
	0,
	0,
	218,
	219,
	5,
	47,
	0,
	0,
	219,
	220,
	5,
	42,
	0,
	0,
	220,
	224,
	1,
	0,
	0,
	0,
	221,
	223,
	9,
	0,
	0,
	0,
	222,
	221,
	1,
	0,
	0,
	0,
	223,
	226,
	1,
	0,
	0,
	0,
	224,
	225,
	1,
	0,
	0,
	0,
	224,
	222,
	1,
	0,
	0,
	0,
	225,
	227,
	1,
	0,
	0,
	0,
	226,
	224,
	1,
	0,
	0,
	0,
	227,
	228,
	5,
	42,
	0,
	0,
	228,
	229,
	5,
	47,
	0,
	0,
	229,
	230,
	1,
	0,
	0,
	0,
	230,
	231,
	6,
	22,
	0,
	0,
	231,
	46,
	1,
	0,
	0,
	0,
	232,
	233,
	5,
	59,
	0,
	0,
	233,
	234,
	1,
	0,
	0,
	0,
	234,
	235,
	6,
	23,
	0,
	0,
	235,
	48,
	1,
	0,
	0,
	0,
	236,
	238,
	7,
	10,
	0,
	0,
	237,
	236,
	1,
	0,
	0,
	0,
	238,
	239,
	1,
	0,
	0,
	0,
	239,
	237,
	1,
	0,
	0,
	0,
	239,
	240,
	1,
	0,
	0,
	0,
	240,
	241,
	1,
	0,
	0,
	0,
	241,
	242,
	6,
	24,
	0,
	0,
	242,
	50,
	1,
	0,
	0,
	0,
	25,
	0,
	84,
	98,
	100,
	112,
	121,
	123,
	132,
	140,
	144,
	149,
	155,
	158,
	164,
	166,
	170,
	175,
	177,
	188,
	194,
	202,
	208,
	213,
	224,
	239,
	1,
	6,
	0,
	0
];
ExpressLexer.vocabulary = new Vocabulary(ExpressLexer.literalNames, ExpressLexer.symbolicNames, []);
ExpressLexer.decisionsToDFA = ExpressLexer._ATN.decisionToState.map((ds, index) => new DFA(ds, index));

// node_modules/@a2ui/agent/src/inference-formats/express/generated/ExpressParser.js
var ExpressParser = class ExpressParser extends Parser {
	get grammarFileName() {
		return "Express.g4";
	}
	get literalNames() {
		return ExpressParser.literalNames;
	}
	get symbolicNames() {
		return ExpressParser.symbolicNames;
	}
	get ruleNames() {
		return ExpressParser.ruleNames;
	}
	get serializedATN() {
		return ExpressParser._serializedATN;
	}
	createFailedPredicateException(predicate, message) {
		return new FailedPredicateException(this, predicate, message);
	}
	constructor(input) {
		super(input);
		this.interpreter = new ParserATNSimulator(this, ExpressParser._ATN, ExpressParser.decisionsToDFA, new PredictionContextCache());
	}
	program() {
		let localContext = new ProgramContext(this.context, this.state);
		this.enterRule(localContext, 0, ExpressParser.RULE_program);
		let _la;
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 37;
			this.errorHandler.sync(this);
			_la = this.tokenStream.LA(1);
			while ((_la & -32) === 0 && (1 << _la & 4193316) !== 0) {
				this.state = 34;
				this.statement();
				this.state = 39;
				this.errorHandler.sync(this);
				_la = this.tokenStream.LA(1);
			}
			this.state = 40;
			this.match(ExpressParser.EOF);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	statement() {
		let localContext = new StatementContext(this.context, this.state);
		this.enterRule(localContext, 2, ExpressParser.RULE_statement);
		try {
			this.state = 44;
			this.errorHandler.sync(this);
			switch (this.interpreter.adaptivePredict(this.tokenStream, 1, this.context)) {
				case 1:
					this.enterOuterAlt(localContext, 1);
					this.state = 42;
					this.assignment();
					break;
				case 2:
					this.enterOuterAlt(localContext, 2);
					this.state = 43;
					this.expression();
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	assignment() {
		let localContext = new AssignmentContext(this.context, this.state);
		this.enterRule(localContext, 4, ExpressParser.RULE_assignment);
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 48;
			this.errorHandler.sync(this);
			switch (this.tokenStream.LA(1)) {
				case ExpressParser.IDENTIFIER:
					this.state = 46;
					this.identifier();
					break;
				case ExpressParser.PATH:
					this.state = 47;
					this.path();
					break;
				default: throw new NoViableAltException(this);
			}
			this.state = 50;
			this.match(ExpressParser.T__0);
			this.state = 51;
			this.expression();
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	expression() {
		let localContext = new ExpressionContext(this.context, this.state);
		this.enterRule(localContext, 6, ExpressParser.RULE_expression);
		try {
			this.state = 60;
			this.errorHandler.sync(this);
			switch (this.interpreter.adaptivePredict(this.tokenStream, 3, this.context)) {
				case 1:
					this.enterOuterAlt(localContext, 1);
					this.state = 53;
					this.array();
					break;
				case 2:
					this.enterOuterAlt(localContext, 2);
					this.state = 54;
					this.map();
					break;
				case 3:
					this.enterOuterAlt(localContext, 3);
					this.state = 55;
					this.path();
					break;
				case 4:
					this.enterOuterAlt(localContext, 4);
					this.state = 56;
					this.check();
					break;
				case 5:
					this.enterOuterAlt(localContext, 5);
					this.state = 57;
					this.call();
					break;
				case 6:
					this.enterOuterAlt(localContext, 6);
					this.state = 58;
					this.variable();
					break;
				case 7:
					this.enterOuterAlt(localContext, 7);
					this.state = 59;
					this.literal();
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	array() {
		let localContext = new ArrayContext(this.context, this.state);
		this.enterRule(localContext, 8, ExpressParser.RULE_array);
		let _la;
		try {
			let alternative;
			this.enterOuterAlt(localContext, 1);
			this.state = 62;
			this.match(ExpressParser.T__1);
			this.state = 74;
			this.errorHandler.sync(this);
			_la = this.tokenStream.LA(1);
			if ((_la & -32) === 0 && (1 << _la & 4193316) !== 0) {
				this.state = 63;
				this.expression();
				this.state = 68;
				this.errorHandler.sync(this);
				alternative = this.interpreter.adaptivePredict(this.tokenStream, 4, this.context);
				while (alternative !== 2 && alternative !== ATN.INVALID_ALT_NUMBER) {
					if (alternative === 1) {
						this.state = 64;
						this.match(ExpressParser.T__2);
						this.state = 65;
						this.expression();
					}
					this.state = 70;
					this.errorHandler.sync(this);
					alternative = this.interpreter.adaptivePredict(this.tokenStream, 4, this.context);
				}
				this.state = 72;
				this.errorHandler.sync(this);
				_la = this.tokenStream.LA(1);
				if (_la === 3) {
					this.state = 71;
					this.match(ExpressParser.T__2);
				}
			}
			this.state = 76;
			this.match(ExpressParser.T__3);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	map() {
		let localContext = new MapContext(this.context, this.state);
		this.enterRule(localContext, 10, ExpressParser.RULE_map);
		let _la;
		try {
			let alternative;
			this.enterOuterAlt(localContext, 1);
			this.state = 78;
			this.match(ExpressParser.T__4);
			this.state = 90;
			this.errorHandler.sync(this);
			_la = this.tokenStream.LA(1);
			if ((_la & -32) === 0 && (1 << _la & 1110016) !== 0) {
				this.state = 79;
				this.map_entry();
				this.state = 84;
				this.errorHandler.sync(this);
				alternative = this.interpreter.adaptivePredict(this.tokenStream, 7, this.context);
				while (alternative !== 2 && alternative !== ATN.INVALID_ALT_NUMBER) {
					if (alternative === 1) {
						this.state = 80;
						this.match(ExpressParser.T__2);
						this.state = 81;
						this.map_entry();
					}
					this.state = 86;
					this.errorHandler.sync(this);
					alternative = this.interpreter.adaptivePredict(this.tokenStream, 7, this.context);
				}
				this.state = 88;
				this.errorHandler.sync(this);
				_la = this.tokenStream.LA(1);
				if (_la === 3) {
					this.state = 87;
					this.match(ExpressParser.T__2);
				}
			}
			this.state = 92;
			this.match(ExpressParser.T__5);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	map_entry() {
		let localContext = new Map_entryContext(this.context, this.state);
		this.enterRule(localContext, 12, ExpressParser.RULE_map_entry);
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 96;
			this.errorHandler.sync(this);
			switch (this.tokenStream.LA(1)) {
				case ExpressParser.IDENTIFIER:
					this.state = 94;
					this.identifier();
					break;
				case ExpressParser.RAW_TRIPLE_STRING:
				case ExpressParser.TRIPLE_STRING:
				case ExpressParser.RAW_STRING:
				case ExpressParser.STANDARD_STRING:
					this.state = 95;
					this.string_();
					break;
				default: throw new NoViableAltException(this);
			}
			this.state = 98;
			this.match(ExpressParser.T__6);
			this.state = 99;
			this.expression();
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	path() {
		let localContext = new PathContext(this.context, this.state);
		this.enterRule(localContext, 14, ExpressParser.RULE_path);
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 101;
			this.match(ExpressParser.PATH);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	check() {
		let localContext = new CheckContext(this.context, this.state);
		this.enterRule(localContext, 16, ExpressParser.RULE_check);
		let _la;
		try {
			let alternative;
			this.enterOuterAlt(localContext, 1);
			this.state = 103;
			this.match(ExpressParser.CHECK);
			this.state = 119;
			this.errorHandler.sync(this);
			_la = this.tokenStream.LA(1);
			if (_la === 8) {
				this.state = 104;
				this.match(ExpressParser.T__7);
				this.state = 116;
				this.errorHandler.sync(this);
				_la = this.tokenStream.LA(1);
				if ((_la & -32) === 0 && (1 << _la & 4193316) !== 0) {
					this.state = 105;
					this.expression();
					this.state = 110;
					this.errorHandler.sync(this);
					alternative = this.interpreter.adaptivePredict(this.tokenStream, 11, this.context);
					while (alternative !== 2 && alternative !== ATN.INVALID_ALT_NUMBER) {
						if (alternative === 1) {
							this.state = 106;
							this.match(ExpressParser.T__2);
							this.state = 107;
							this.expression();
						}
						this.state = 112;
						this.errorHandler.sync(this);
						alternative = this.interpreter.adaptivePredict(this.tokenStream, 11, this.context);
					}
					this.state = 114;
					this.errorHandler.sync(this);
					_la = this.tokenStream.LA(1);
					if (_la === 3) {
						this.state = 113;
						this.match(ExpressParser.T__2);
					}
				}
				this.state = 118;
				this.match(ExpressParser.T__8);
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	call() {
		let localContext = new CallContext(this.context, this.state);
		this.enterRule(localContext, 18, ExpressParser.RULE_call);
		let _la;
		try {
			let alternative;
			this.enterOuterAlt(localContext, 1);
			this.state = 121;
			this.function_name();
			this.state = 122;
			this.match(ExpressParser.T__7);
			this.state = 134;
			this.errorHandler.sync(this);
			_la = this.tokenStream.LA(1);
			if ((_la & -32) === 0 && (1 << _la & 4193316) !== 0) {
				this.state = 123;
				this.arg();
				this.state = 128;
				this.errorHandler.sync(this);
				alternative = this.interpreter.adaptivePredict(this.tokenStream, 15, this.context);
				while (alternative !== 2 && alternative !== ATN.INVALID_ALT_NUMBER) {
					if (alternative === 1) {
						this.state = 124;
						this.match(ExpressParser.T__2);
						this.state = 125;
						this.arg();
					}
					this.state = 130;
					this.errorHandler.sync(this);
					alternative = this.interpreter.adaptivePredict(this.tokenStream, 15, this.context);
				}
				this.state = 132;
				this.errorHandler.sync(this);
				_la = this.tokenStream.LA(1);
				if (_la === 3) {
					this.state = 131;
					this.match(ExpressParser.T__2);
				}
			}
			this.state = 136;
			this.match(ExpressParser.T__8);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	function_name() {
		let localContext = new Function_nameContext(this.context, this.state);
		this.enterRule(localContext, 20, ExpressParser.RULE_function_name);
		try {
			this.state = 140;
			this.errorHandler.sync(this);
			switch (this.tokenStream.LA(1)) {
				case ExpressParser.IDENTIFIER:
					this.enterOuterAlt(localContext, 1);
					this.state = 138;
					this.identifier();
					break;
				case ExpressParser.SYSTEM_IDENTIFIER:
					this.enterOuterAlt(localContext, 2);
					this.state = 139;
					this.match(ExpressParser.SYSTEM_IDENTIFIER);
					break;
				default: throw new NoViableAltException(this);
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	arg() {
		let localContext = new ArgContext(this.context, this.state);
		this.enterRule(localContext, 22, ExpressParser.RULE_arg);
		try {
			this.state = 144;
			this.errorHandler.sync(this);
			switch (this.interpreter.adaptivePredict(this.tokenStream, 19, this.context)) {
				case 1:
					this.enterOuterAlt(localContext, 1);
					this.state = 142;
					this.named_arg();
					break;
				case 2:
					this.enterOuterAlt(localContext, 2);
					this.state = 143;
					this.expression();
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	named_arg() {
		let localContext = new Named_argContext(this.context, this.state);
		this.enterRule(localContext, 24, ExpressParser.RULE_named_arg);
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 146;
			this.identifier();
			this.state = 147;
			this.match(ExpressParser.T__0);
			this.state = 148;
			this.expression();
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	variable() {
		let localContext = new VariableContext(this.context, this.state);
		this.enterRule(localContext, 26, ExpressParser.RULE_variable);
		try {
			this.state = 152;
			this.errorHandler.sync(this);
			switch (this.tokenStream.LA(1)) {
				case ExpressParser.T__9:
					this.enterOuterAlt(localContext, 1);
					this.state = 150;
					this.match(ExpressParser.T__9);
					break;
				case ExpressParser.IDENTIFIER:
					this.enterOuterAlt(localContext, 2);
					this.state = 151;
					this.identifier();
					break;
				default: throw new NoViableAltException(this);
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	literal() {
		let localContext = new LiteralContext(this.context, this.state);
		this.enterRule(localContext, 28, ExpressParser.RULE_literal);
		try {
			this.state = 158;
			this.errorHandler.sync(this);
			switch (this.tokenStream.LA(1)) {
				case ExpressParser.RAW_TRIPLE_STRING:
				case ExpressParser.TRIPLE_STRING:
				case ExpressParser.RAW_STRING:
				case ExpressParser.STANDARD_STRING:
					this.enterOuterAlt(localContext, 1);
					this.state = 154;
					this.string_();
					break;
				case ExpressParser.NUMBER:
					this.enterOuterAlt(localContext, 2);
					this.state = 155;
					this.match(ExpressParser.NUMBER);
					break;
				case ExpressParser.BOOLEAN:
					this.enterOuterAlt(localContext, 3);
					this.state = 156;
					this.match(ExpressParser.BOOLEAN);
					break;
				case ExpressParser.T__10:
					this.enterOuterAlt(localContext, 4);
					this.state = 157;
					this.match(ExpressParser.T__10);
					break;
				default: throw new NoViableAltException(this);
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	identifier() {
		let localContext = new IdentifierContext(this.context, this.state);
		this.enterRule(localContext, 30, ExpressParser.RULE_identifier);
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 160;
			this.match(ExpressParser.IDENTIFIER);
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	string_() {
		let localContext = new StringContext(this.context, this.state);
		this.enterRule(localContext, 32, ExpressParser.RULE_string);
		let _la;
		try {
			this.enterOuterAlt(localContext, 1);
			this.state = 162;
			_la = this.tokenStream.LA(1);
			if (!((_la & -32) === 0 && (1 << _la & 61440) !== 0)) this.errorHandler.recoverInline(this);
			else {
				this.errorHandler.reportMatch(this);
				this.consume();
			}
		} catch (re) {
			if (re instanceof RecognitionException) {
				this.errorHandler.reportError(this, re);
				this.errorHandler.recover(this, re);
			} else throw re;
		} finally {
			this.exitRule();
		}
		return localContext;
	}
	static get _ATN() {
		if (!ExpressParser.__ATN) ExpressParser.__ATN = new ATNDeserializer().deserialize(ExpressParser._serializedATN);
		return ExpressParser.__ATN;
	}
	get vocabulary() {
		return ExpressParser.vocabulary;
	}
};
ExpressParser.T__0 = 1;
ExpressParser.T__1 = 2;
ExpressParser.T__2 = 3;
ExpressParser.T__3 = 4;
ExpressParser.T__4 = 5;
ExpressParser.T__5 = 6;
ExpressParser.T__6 = 7;
ExpressParser.T__7 = 8;
ExpressParser.T__8 = 9;
ExpressParser.T__9 = 10;
ExpressParser.T__10 = 11;
ExpressParser.RAW_TRIPLE_STRING = 12;
ExpressParser.TRIPLE_STRING = 13;
ExpressParser.RAW_STRING = 14;
ExpressParser.STANDARD_STRING = 15;
ExpressParser.PATH = 16;
ExpressParser.CHECK = 17;
ExpressParser.NUMBER = 18;
ExpressParser.BOOLEAN = 19;
ExpressParser.IDENTIFIER = 20;
ExpressParser.SYSTEM_IDENTIFIER = 21;
ExpressParser.COMMENT = 22;
ExpressParser.BLOCK_COMMENT = 23;
ExpressParser.SEMICOLON = 24;
ExpressParser.WS = 25;
ExpressParser.RULE_program = 0;
ExpressParser.RULE_statement = 1;
ExpressParser.RULE_assignment = 2;
ExpressParser.RULE_expression = 3;
ExpressParser.RULE_array = 4;
ExpressParser.RULE_map = 5;
ExpressParser.RULE_map_entry = 6;
ExpressParser.RULE_path = 7;
ExpressParser.RULE_check = 8;
ExpressParser.RULE_call = 9;
ExpressParser.RULE_function_name = 10;
ExpressParser.RULE_arg = 11;
ExpressParser.RULE_named_arg = 12;
ExpressParser.RULE_variable = 13;
ExpressParser.RULE_literal = 14;
ExpressParser.RULE_identifier = 15;
ExpressParser.RULE_string = 16;
ExpressParser.literalNames = [
	null,
	"'='",
	"'['",
	"','",
	"']'",
	"'{'",
	"'}'",
	"':'",
	"'('",
	"')'",
	"'_'",
	"'null'",
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	"';'"
];
ExpressParser.symbolicNames = [
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	null,
	"RAW_TRIPLE_STRING",
	"TRIPLE_STRING",
	"RAW_STRING",
	"STANDARD_STRING",
	"PATH",
	"CHECK",
	"NUMBER",
	"BOOLEAN",
	"IDENTIFIER",
	"SYSTEM_IDENTIFIER",
	"COMMENT",
	"BLOCK_COMMENT",
	"SEMICOLON",
	"WS"
];
ExpressParser.ruleNames = [
	"program",
	"statement",
	"assignment",
	"expression",
	"array",
	"map",
	"map_entry",
	"path",
	"check",
	"call",
	"function_name",
	"arg",
	"named_arg",
	"variable",
	"literal",
	"identifier",
	"string"
];
ExpressParser._serializedATN = [
	4,
	1,
	25,
	165,
	2,
	0,
	7,
	0,
	2,
	1,
	7,
	1,
	2,
	2,
	7,
	2,
	2,
	3,
	7,
	3,
	2,
	4,
	7,
	4,
	2,
	5,
	7,
	5,
	2,
	6,
	7,
	6,
	2,
	7,
	7,
	7,
	2,
	8,
	7,
	8,
	2,
	9,
	7,
	9,
	2,
	10,
	7,
	10,
	2,
	11,
	7,
	11,
	2,
	12,
	7,
	12,
	2,
	13,
	7,
	13,
	2,
	14,
	7,
	14,
	2,
	15,
	7,
	15,
	2,
	16,
	7,
	16,
	1,
	0,
	5,
	0,
	36,
	8,
	0,
	10,
	0,
	12,
	0,
	39,
	9,
	0,
	1,
	0,
	1,
	0,
	1,
	1,
	1,
	1,
	3,
	1,
	45,
	8,
	1,
	1,
	2,
	1,
	2,
	3,
	2,
	49,
	8,
	2,
	1,
	2,
	1,
	2,
	1,
	2,
	1,
	3,
	1,
	3,
	1,
	3,
	1,
	3,
	1,
	3,
	1,
	3,
	1,
	3,
	3,
	3,
	61,
	8,
	3,
	1,
	4,
	1,
	4,
	1,
	4,
	1,
	4,
	5,
	4,
	67,
	8,
	4,
	10,
	4,
	12,
	4,
	70,
	9,
	4,
	1,
	4,
	3,
	4,
	73,
	8,
	4,
	3,
	4,
	75,
	8,
	4,
	1,
	4,
	1,
	4,
	1,
	5,
	1,
	5,
	1,
	5,
	1,
	5,
	5,
	5,
	83,
	8,
	5,
	10,
	5,
	12,
	5,
	86,
	9,
	5,
	1,
	5,
	3,
	5,
	89,
	8,
	5,
	3,
	5,
	91,
	8,
	5,
	1,
	5,
	1,
	5,
	1,
	6,
	1,
	6,
	3,
	6,
	97,
	8,
	6,
	1,
	6,
	1,
	6,
	1,
	6,
	1,
	7,
	1,
	7,
	1,
	8,
	1,
	8,
	1,
	8,
	1,
	8,
	1,
	8,
	5,
	8,
	109,
	8,
	8,
	10,
	8,
	12,
	8,
	112,
	9,
	8,
	1,
	8,
	3,
	8,
	115,
	8,
	8,
	3,
	8,
	117,
	8,
	8,
	1,
	8,
	3,
	8,
	120,
	8,
	8,
	1,
	9,
	1,
	9,
	1,
	9,
	1,
	9,
	1,
	9,
	5,
	9,
	127,
	8,
	9,
	10,
	9,
	12,
	9,
	130,
	9,
	9,
	1,
	9,
	3,
	9,
	133,
	8,
	9,
	3,
	9,
	135,
	8,
	9,
	1,
	9,
	1,
	9,
	1,
	10,
	1,
	10,
	3,
	10,
	141,
	8,
	10,
	1,
	11,
	1,
	11,
	3,
	11,
	145,
	8,
	11,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	12,
	1,
	13,
	1,
	13,
	3,
	13,
	153,
	8,
	13,
	1,
	14,
	1,
	14,
	1,
	14,
	1,
	14,
	3,
	14,
	159,
	8,
	14,
	1,
	15,
	1,
	15,
	1,
	16,
	1,
	16,
	1,
	16,
	0,
	0,
	17,
	0,
	2,
	4,
	6,
	8,
	10,
	12,
	14,
	16,
	18,
	20,
	22,
	24,
	26,
	28,
	30,
	32,
	0,
	1,
	1,
	0,
	12,
	15,
	176,
	0,
	37,
	1,
	0,
	0,
	0,
	2,
	44,
	1,
	0,
	0,
	0,
	4,
	48,
	1,
	0,
	0,
	0,
	6,
	60,
	1,
	0,
	0,
	0,
	8,
	62,
	1,
	0,
	0,
	0,
	10,
	78,
	1,
	0,
	0,
	0,
	12,
	96,
	1,
	0,
	0,
	0,
	14,
	101,
	1,
	0,
	0,
	0,
	16,
	103,
	1,
	0,
	0,
	0,
	18,
	121,
	1,
	0,
	0,
	0,
	20,
	140,
	1,
	0,
	0,
	0,
	22,
	144,
	1,
	0,
	0,
	0,
	24,
	146,
	1,
	0,
	0,
	0,
	26,
	152,
	1,
	0,
	0,
	0,
	28,
	158,
	1,
	0,
	0,
	0,
	30,
	160,
	1,
	0,
	0,
	0,
	32,
	162,
	1,
	0,
	0,
	0,
	34,
	36,
	3,
	2,
	1,
	0,
	35,
	34,
	1,
	0,
	0,
	0,
	36,
	39,
	1,
	0,
	0,
	0,
	37,
	35,
	1,
	0,
	0,
	0,
	37,
	38,
	1,
	0,
	0,
	0,
	38,
	40,
	1,
	0,
	0,
	0,
	39,
	37,
	1,
	0,
	0,
	0,
	40,
	41,
	5,
	0,
	0,
	1,
	41,
	1,
	1,
	0,
	0,
	0,
	42,
	45,
	3,
	4,
	2,
	0,
	43,
	45,
	3,
	6,
	3,
	0,
	44,
	42,
	1,
	0,
	0,
	0,
	44,
	43,
	1,
	0,
	0,
	0,
	45,
	3,
	1,
	0,
	0,
	0,
	46,
	49,
	3,
	30,
	15,
	0,
	47,
	49,
	3,
	14,
	7,
	0,
	48,
	46,
	1,
	0,
	0,
	0,
	48,
	47,
	1,
	0,
	0,
	0,
	49,
	50,
	1,
	0,
	0,
	0,
	50,
	51,
	5,
	1,
	0,
	0,
	51,
	52,
	3,
	6,
	3,
	0,
	52,
	5,
	1,
	0,
	0,
	0,
	53,
	61,
	3,
	8,
	4,
	0,
	54,
	61,
	3,
	10,
	5,
	0,
	55,
	61,
	3,
	14,
	7,
	0,
	56,
	61,
	3,
	16,
	8,
	0,
	57,
	61,
	3,
	18,
	9,
	0,
	58,
	61,
	3,
	26,
	13,
	0,
	59,
	61,
	3,
	28,
	14,
	0,
	60,
	53,
	1,
	0,
	0,
	0,
	60,
	54,
	1,
	0,
	0,
	0,
	60,
	55,
	1,
	0,
	0,
	0,
	60,
	56,
	1,
	0,
	0,
	0,
	60,
	57,
	1,
	0,
	0,
	0,
	60,
	58,
	1,
	0,
	0,
	0,
	60,
	59,
	1,
	0,
	0,
	0,
	61,
	7,
	1,
	0,
	0,
	0,
	62,
	74,
	5,
	2,
	0,
	0,
	63,
	68,
	3,
	6,
	3,
	0,
	64,
	65,
	5,
	3,
	0,
	0,
	65,
	67,
	3,
	6,
	3,
	0,
	66,
	64,
	1,
	0,
	0,
	0,
	67,
	70,
	1,
	0,
	0,
	0,
	68,
	66,
	1,
	0,
	0,
	0,
	68,
	69,
	1,
	0,
	0,
	0,
	69,
	72,
	1,
	0,
	0,
	0,
	70,
	68,
	1,
	0,
	0,
	0,
	71,
	73,
	5,
	3,
	0,
	0,
	72,
	71,
	1,
	0,
	0,
	0,
	72,
	73,
	1,
	0,
	0,
	0,
	73,
	75,
	1,
	0,
	0,
	0,
	74,
	63,
	1,
	0,
	0,
	0,
	74,
	75,
	1,
	0,
	0,
	0,
	75,
	76,
	1,
	0,
	0,
	0,
	76,
	77,
	5,
	4,
	0,
	0,
	77,
	9,
	1,
	0,
	0,
	0,
	78,
	90,
	5,
	5,
	0,
	0,
	79,
	84,
	3,
	12,
	6,
	0,
	80,
	81,
	5,
	3,
	0,
	0,
	81,
	83,
	3,
	12,
	6,
	0,
	82,
	80,
	1,
	0,
	0,
	0,
	83,
	86,
	1,
	0,
	0,
	0,
	84,
	82,
	1,
	0,
	0,
	0,
	84,
	85,
	1,
	0,
	0,
	0,
	85,
	88,
	1,
	0,
	0,
	0,
	86,
	84,
	1,
	0,
	0,
	0,
	87,
	89,
	5,
	3,
	0,
	0,
	88,
	87,
	1,
	0,
	0,
	0,
	88,
	89,
	1,
	0,
	0,
	0,
	89,
	91,
	1,
	0,
	0,
	0,
	90,
	79,
	1,
	0,
	0,
	0,
	90,
	91,
	1,
	0,
	0,
	0,
	91,
	92,
	1,
	0,
	0,
	0,
	92,
	93,
	5,
	6,
	0,
	0,
	93,
	11,
	1,
	0,
	0,
	0,
	94,
	97,
	3,
	30,
	15,
	0,
	95,
	97,
	3,
	32,
	16,
	0,
	96,
	94,
	1,
	0,
	0,
	0,
	96,
	95,
	1,
	0,
	0,
	0,
	97,
	98,
	1,
	0,
	0,
	0,
	98,
	99,
	5,
	7,
	0,
	0,
	99,
	100,
	3,
	6,
	3,
	0,
	100,
	13,
	1,
	0,
	0,
	0,
	101,
	102,
	5,
	16,
	0,
	0,
	102,
	15,
	1,
	0,
	0,
	0,
	103,
	119,
	5,
	17,
	0,
	0,
	104,
	116,
	5,
	8,
	0,
	0,
	105,
	110,
	3,
	6,
	3,
	0,
	106,
	107,
	5,
	3,
	0,
	0,
	107,
	109,
	3,
	6,
	3,
	0,
	108,
	106,
	1,
	0,
	0,
	0,
	109,
	112,
	1,
	0,
	0,
	0,
	110,
	108,
	1,
	0,
	0,
	0,
	110,
	111,
	1,
	0,
	0,
	0,
	111,
	114,
	1,
	0,
	0,
	0,
	112,
	110,
	1,
	0,
	0,
	0,
	113,
	115,
	5,
	3,
	0,
	0,
	114,
	113,
	1,
	0,
	0,
	0,
	114,
	115,
	1,
	0,
	0,
	0,
	115,
	117,
	1,
	0,
	0,
	0,
	116,
	105,
	1,
	0,
	0,
	0,
	116,
	117,
	1,
	0,
	0,
	0,
	117,
	118,
	1,
	0,
	0,
	0,
	118,
	120,
	5,
	9,
	0,
	0,
	119,
	104,
	1,
	0,
	0,
	0,
	119,
	120,
	1,
	0,
	0,
	0,
	120,
	17,
	1,
	0,
	0,
	0,
	121,
	122,
	3,
	20,
	10,
	0,
	122,
	134,
	5,
	8,
	0,
	0,
	123,
	128,
	3,
	22,
	11,
	0,
	124,
	125,
	5,
	3,
	0,
	0,
	125,
	127,
	3,
	22,
	11,
	0,
	126,
	124,
	1,
	0,
	0,
	0,
	127,
	130,
	1,
	0,
	0,
	0,
	128,
	126,
	1,
	0,
	0,
	0,
	128,
	129,
	1,
	0,
	0,
	0,
	129,
	132,
	1,
	0,
	0,
	0,
	130,
	128,
	1,
	0,
	0,
	0,
	131,
	133,
	5,
	3,
	0,
	0,
	132,
	131,
	1,
	0,
	0,
	0,
	132,
	133,
	1,
	0,
	0,
	0,
	133,
	135,
	1,
	0,
	0,
	0,
	134,
	123,
	1,
	0,
	0,
	0,
	134,
	135,
	1,
	0,
	0,
	0,
	135,
	136,
	1,
	0,
	0,
	0,
	136,
	137,
	5,
	9,
	0,
	0,
	137,
	19,
	1,
	0,
	0,
	0,
	138,
	141,
	3,
	30,
	15,
	0,
	139,
	141,
	5,
	21,
	0,
	0,
	140,
	138,
	1,
	0,
	0,
	0,
	140,
	139,
	1,
	0,
	0,
	0,
	141,
	21,
	1,
	0,
	0,
	0,
	142,
	145,
	3,
	24,
	12,
	0,
	143,
	145,
	3,
	6,
	3,
	0,
	144,
	142,
	1,
	0,
	0,
	0,
	144,
	143,
	1,
	0,
	0,
	0,
	145,
	23,
	1,
	0,
	0,
	0,
	146,
	147,
	3,
	30,
	15,
	0,
	147,
	148,
	5,
	1,
	0,
	0,
	148,
	149,
	3,
	6,
	3,
	0,
	149,
	25,
	1,
	0,
	0,
	0,
	150,
	153,
	5,
	10,
	0,
	0,
	151,
	153,
	3,
	30,
	15,
	0,
	152,
	150,
	1,
	0,
	0,
	0,
	152,
	151,
	1,
	0,
	0,
	0,
	153,
	27,
	1,
	0,
	0,
	0,
	154,
	159,
	3,
	32,
	16,
	0,
	155,
	159,
	5,
	18,
	0,
	0,
	156,
	159,
	5,
	19,
	0,
	0,
	157,
	159,
	5,
	11,
	0,
	0,
	158,
	154,
	1,
	0,
	0,
	0,
	158,
	155,
	1,
	0,
	0,
	0,
	158,
	156,
	1,
	0,
	0,
	0,
	158,
	157,
	1,
	0,
	0,
	0,
	159,
	29,
	1,
	0,
	0,
	0,
	160,
	161,
	5,
	20,
	0,
	0,
	161,
	31,
	1,
	0,
	0,
	0,
	162,
	163,
	7,
	0,
	0,
	0,
	163,
	33,
	1,
	0,
	0,
	0,
	22,
	37,
	44,
	48,
	60,
	68,
	72,
	74,
	84,
	88,
	90,
	96,
	110,
	114,
	116,
	119,
	128,
	132,
	134,
	140,
	144,
	152,
	158
];
ExpressParser.vocabulary = new Vocabulary(ExpressParser.literalNames, ExpressParser.symbolicNames, []);
ExpressParser.decisionsToDFA = ExpressParser._ATN.decisionToState.map((ds, index) => new DFA(ds, index));
var ProgramContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	EOF() {
		return this.getToken(ExpressParser.EOF, 0);
	}
	statement(i) {
		if (i === void 0) return this.getRuleContexts(StatementContext);
		return this.getRuleContext(i, StatementContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_program;
	}
	accept(visitor) {
		if (visitor.visitProgram) return visitor.visitProgram(this);
		else return visitor.visitChildren(this);
	}
};
var StatementContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	assignment() {
		return this.getRuleContext(0, AssignmentContext);
	}
	expression() {
		return this.getRuleContext(0, ExpressionContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_statement;
	}
	accept(visitor) {
		if (visitor.visitStatement) return visitor.visitStatement(this);
		else return visitor.visitChildren(this);
	}
};
var AssignmentContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	expression() {
		return this.getRuleContext(0, ExpressionContext);
	}
	identifier() {
		return this.getRuleContext(0, IdentifierContext);
	}
	path() {
		return this.getRuleContext(0, PathContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_assignment;
	}
	accept(visitor) {
		if (visitor.visitAssignment) return visitor.visitAssignment(this);
		else return visitor.visitChildren(this);
	}
};
var ExpressionContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	array() {
		return this.getRuleContext(0, ArrayContext);
	}
	map() {
		return this.getRuleContext(0, MapContext);
	}
	path() {
		return this.getRuleContext(0, PathContext);
	}
	check() {
		return this.getRuleContext(0, CheckContext);
	}
	call() {
		return this.getRuleContext(0, CallContext);
	}
	variable() {
		return this.getRuleContext(0, VariableContext);
	}
	literal() {
		return this.getRuleContext(0, LiteralContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_expression;
	}
	accept(visitor) {
		if (visitor.visitExpression) return visitor.visitExpression(this);
		else return visitor.visitChildren(this);
	}
};
var ArrayContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	expression(i) {
		if (i === void 0) return this.getRuleContexts(ExpressionContext);
		return this.getRuleContext(i, ExpressionContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_array;
	}
	accept(visitor) {
		if (visitor.visitArray) return visitor.visitArray(this);
		else return visitor.visitChildren(this);
	}
};
var MapContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	map_entry(i) {
		if (i === void 0) return this.getRuleContexts(Map_entryContext);
		return this.getRuleContext(i, Map_entryContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_map;
	}
	accept(visitor) {
		if (visitor.visitMap) return visitor.visitMap(this);
		else return visitor.visitChildren(this);
	}
};
var Map_entryContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	expression() {
		return this.getRuleContext(0, ExpressionContext);
	}
	identifier() {
		return this.getRuleContext(0, IdentifierContext);
	}
	string() {
		return this.getRuleContext(0, StringContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_map_entry;
	}
	accept(visitor) {
		if (visitor.visitMap_entry) return visitor.visitMap_entry(this);
		else return visitor.visitChildren(this);
	}
};
var PathContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	PATH() {
		return this.getToken(ExpressParser.PATH, 0);
	}
	get ruleIndex() {
		return ExpressParser.RULE_path;
	}
	accept(visitor) {
		if (visitor.visitPath) return visitor.visitPath(this);
		else return visitor.visitChildren(this);
	}
};
var CheckContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	CHECK() {
		return this.getToken(ExpressParser.CHECK, 0);
	}
	expression(i) {
		if (i === void 0) return this.getRuleContexts(ExpressionContext);
		return this.getRuleContext(i, ExpressionContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_check;
	}
	accept(visitor) {
		if (visitor.visitCheck) return visitor.visitCheck(this);
		else return visitor.visitChildren(this);
	}
};
var CallContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	function_name() {
		return this.getRuleContext(0, Function_nameContext);
	}
	arg(i) {
		if (i === void 0) return this.getRuleContexts(ArgContext);
		return this.getRuleContext(i, ArgContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_call;
	}
	accept(visitor) {
		if (visitor.visitCall) return visitor.visitCall(this);
		else return visitor.visitChildren(this);
	}
};
var Function_nameContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	identifier() {
		return this.getRuleContext(0, IdentifierContext);
	}
	SYSTEM_IDENTIFIER() {
		return this.getToken(ExpressParser.SYSTEM_IDENTIFIER, 0);
	}
	get ruleIndex() {
		return ExpressParser.RULE_function_name;
	}
	accept(visitor) {
		if (visitor.visitFunction_name) return visitor.visitFunction_name(this);
		else return visitor.visitChildren(this);
	}
};
var ArgContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	named_arg() {
		return this.getRuleContext(0, Named_argContext);
	}
	expression() {
		return this.getRuleContext(0, ExpressionContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_arg;
	}
	accept(visitor) {
		if (visitor.visitArg) return visitor.visitArg(this);
		else return visitor.visitChildren(this);
	}
};
var Named_argContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	identifier() {
		return this.getRuleContext(0, IdentifierContext);
	}
	expression() {
		return this.getRuleContext(0, ExpressionContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_named_arg;
	}
	accept(visitor) {
		if (visitor.visitNamed_arg) return visitor.visitNamed_arg(this);
		else return visitor.visitChildren(this);
	}
};
var VariableContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	identifier() {
		return this.getRuleContext(0, IdentifierContext);
	}
	get ruleIndex() {
		return ExpressParser.RULE_variable;
	}
	accept(visitor) {
		if (visitor.visitVariable) return visitor.visitVariable(this);
		else return visitor.visitChildren(this);
	}
};
var LiteralContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	string() {
		return this.getRuleContext(0, StringContext);
	}
	NUMBER() {
		return this.getToken(ExpressParser.NUMBER, 0);
	}
	BOOLEAN() {
		return this.getToken(ExpressParser.BOOLEAN, 0);
	}
	get ruleIndex() {
		return ExpressParser.RULE_literal;
	}
	accept(visitor) {
		if (visitor.visitLiteral) return visitor.visitLiteral(this);
		else return visitor.visitChildren(this);
	}
};
var IdentifierContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	IDENTIFIER() {
		return this.getToken(ExpressParser.IDENTIFIER, 0);
	}
	get ruleIndex() {
		return ExpressParser.RULE_identifier;
	}
	accept(visitor) {
		if (visitor.visitIdentifier) return visitor.visitIdentifier(this);
		else return visitor.visitChildren(this);
	}
};
var StringContext = class extends ParserRuleContext {
	constructor(parent, invokingState) {
		super(parent, invokingState);
	}
	RAW_TRIPLE_STRING() {
		return this.getToken(ExpressParser.RAW_TRIPLE_STRING, 0);
	}
	TRIPLE_STRING() {
		return this.getToken(ExpressParser.TRIPLE_STRING, 0);
	}
	RAW_STRING() {
		return this.getToken(ExpressParser.RAW_STRING, 0);
	}
	STANDARD_STRING() {
		return this.getToken(ExpressParser.STANDARD_STRING, 0);
	}
	get ruleIndex() {
		return ExpressParser.RULE_string;
	}
	accept(visitor) {
		if (visitor.visitString) return visitor.visitString(this);
		else return visitor.visitChildren(this);
	}
};

// node_modules/@a2ui/agent/src/inference-formats/express/generated/ExpressVisitor.js
var ExpressVisitor = class extends AbstractParseTreeVisitor {};

// node_modules/@a2ui/agent/src/inference-formats/express/visitor.js
function isExpressNode(val, kind) {
	return typeof val === "object" && val !== null && !Array.isArray(val) && val.kind === kind;
}
function setOwnEntry(target, key, value) {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true
	});
}
function isArgKeyword(val) {
	return typeof val === "object" && val !== null && val.type === "kw" && typeof val.key === "string";
}
function isArgPositional(val) {
	return typeof val === "object" && val !== null && val.type === "pos";
}
function parseNumberLiteral(text) {
	const value = Number(text);
	if (!Number.isFinite(value)) throw new ExpressParseError(`Number literal ${text} is out of range.`);
	return value;
}
function unescapeString(val) {
	return val.replace(/\\([\s\S])/gu, (match, char) => {
		switch (char) {
			case "n": return "\n";
			case "r": return "\r";
			case "t": return "	";
			case "\\": return "\\";
			case "\"": return "\"";
			default: return match;
		}
	});
}
var ExpressErrorListener = class extends BaseErrorListener {
	constructor() {
		super(...arguments);
		this.errors = [];
	}
	syntaxError(recognizer, _offendingSymbol, line, column, msg, _e) {
		const isLexer = recognizer instanceof Lexer;
		this.errors.push([
			line,
			column,
			msg,
			isLexer
		]);
	}
};
var ExpressAstVisitor = class extends ExpressVisitor {
	constructor(firstErrorLine) {
		super();
		this.visitProgram = (ctx) => {
			const statements = [];
			for (const stmtCtx of ctx.statement()) {
				if (this.firstErrorLine !== void 0 && stmtCtx.start !== null && stmtCtx.start.line >= this.firstErrorLine) break;
				try {
					const stmt = this.visit(stmtCtx);
					if (stmt !== null && stmt !== void 0) statements.push(stmt);
				} catch {}
			}
			return statements;
		};
		this.visitStatement = (ctx) => {
			if (ctx.assignment()) return this.visit(ctx.assignment());
			if (ctx.expression()) return ["EXPR", this.visit(ctx.expression())];
			return null;
		};
		this.visitAssignment = (ctx) => {
			let target;
			if (ctx.identifier()) target = ctx.identifier().getText();
			else target = ctx.path().getText();
			const value = this.visit(ctx.expression());
			return [
				"ASSIGN",
				target,
				value
			];
		};
		this.visitExpression = (ctx) => {
			const child = ctx.getChild(0);
			return child ? this.visit(child) : null;
		};
		this.visitArray = (ctx) => {
			return ctx.expression().map((expr) => this.visit(expr));
		};
		this.visitMap = (ctx) => {
			const entries = {};
			for (const entry of ctx.map_entry()) {
				const [k, v] = this.visit(entry);
				setOwnEntry(entries, k, v);
			}
			return {
				kind: "map",
				entries
			};
		};
		this.visitMap_entry = (ctx) => {
			let k;
			if (ctx.identifier()) k = ctx.identifier().getText();
			else k = this.visit(ctx.string());
			const v = this.visit(ctx.expression());
			return [k, v];
		};
		this.visitPath = (ctx) => {
			return {
				kind: "path",
				path: ctx.PATH().getText().slice(1)
			};
		};
		this.visitCheck = (ctx) => {
			const name = ctx.CHECK().getText().slice(1);
			const args = [];
			for (const expr of ctx.expression()) args.push(this.visit(expr));
			return {
				kind: "check",
				name,
				args
			};
		};
		this.visitArg = (ctx) => {
			if (ctx.named_arg()) {
				const [k, v] = this.visit(ctx.named_arg());
				return {
					type: "kw",
					key: k,
					value: v
				};
			}
			return {
				type: "pos",
				value: this.visit(ctx.expression())
			};
		};
		this.visitNamed_arg = (ctx) => {
			return [ctx.identifier().getText(), this.visit(ctx.expression())];
		};
		this.visitCall = (ctx) => {
			const name = ctx.function_name().getText();
			const args = [];
			const kwargs = {};
			for (const argCtx of ctx.arg()) {
				const res = this.visit(argCtx);
				if (isArgKeyword(res)) setOwnEntry(kwargs, res.key, res.value);
				else if (isArgPositional(res)) args.push(res.value);
				else args.push(res ?? null);
			}
			return {
				kind: "call",
				name,
				args,
				kwargs
			};
		};
		this.visitVariable = (ctx) => {
			if (ctx.identifier()) return {
				kind: "variable",
				name: ctx.identifier().getText()
			};
			return { kind: "skipped" };
		};
		this.visitLiteral = (ctx) => {
			if (ctx.string()) return this.visit(ctx.string());
			if (ctx.NUMBER()) return parseNumberLiteral(ctx.NUMBER().getText());
			if (ctx.BOOLEAN()) return ctx.BOOLEAN().getText() === "true";
			return null;
		};
		this.visitIdentifier = (ctx) => {
			return ctx.IDENTIFIER().getText();
		};
		this.visitString = (ctx) => {
			if (ctx.RAW_TRIPLE_STRING()) return ctx.RAW_TRIPLE_STRING().getText().slice(4, -3);
			if (ctx.RAW_STRING()) return ctx.RAW_STRING().getText().slice(2, -1);
			if (ctx.TRIPLE_STRING()) return unescapeString(ctx.TRIPLE_STRING().getText().slice(3, -3));
			if (ctx.STANDARD_STRING()) return unescapeString(ctx.STANDARD_STRING().getText().slice(1, -1).replace(/^[\r\n]+|[\r\n]+$/g, ""));
			return ctx.getText();
		};
		this.firstErrorLine = firstErrorLine;
	}
};
const IDENT_START = "a-zA-Z_";
const IDENT_CHARS = "a-zA-Z0-9_";
const IDENTIFIER = `[${IDENT_START}][${IDENT_CHARS}]*`;
const SQL_COMMENT_OR_TOKEN_REGEX = /([rR]"""[\s\S]*?"""|[rR]"[^\r\n"]*"|"""(?:\\[\s\S]|[^\\])*?"""|"(?:\\[\s\S]|[^\\])*?"|(?:#|\/\/)[^\r\n]*|\/\*[\s\S]*?\*\/)|--([^\r\n]*)/g;
const DECLARED_LHS_REGEX = new RegExp(`^[ \\t]*(${IDENTIFIER})[ \\t]*=(?!=)`, "gm");
const SPLIT_LHS_REGEX = new RegExp(`^([ \\t]*${IDENTIFIER})[ \\t]*(\\r?\\n)[ \\t]*([${IDENT_CHARS}]+)(?=[ \\t]*=(?!=))`, "gm");
const SPLIT_DATA_PATH_REGEX = /* @__PURE__ */ new RegExp("(\\$[a-zA-Z0-9_/]*/)[ \\t]*(\\r?\\n)[ \\t]*([a-zA-Z0-9_/]+)", "g");
const IDENT_ONLY_REGEX = new RegExp(`^${IDENTIFIER}$`);
const ASSIGN_EQUALS_REGEX = /^[ \t]*=(?!=)/;
const SPLIT_ARG_IDENT_REGEX = new RegExp(`([([,:=][ \\t]*\\r?\\n?[ \\t]*|[([,:=][ \\t]*)(${IDENTIFIER})[ \\t]*(\\r?\\n)[ \\t]*([${IDENT_CHARS}]+)(?=[ \\t]*[,)\\]}]|\\s*\\r?\\n)`, "g");
function normalizeExpressSource(source) {
	const segments = [];
	let pos = 0;
	for (const m of source.matchAll(SQL_COMMENT_OR_TOKEN_REGEX)) {
		const idx = m.index ?? 0;
		if (idx > pos) segments.push({
			isTok: false,
			text: source.slice(pos, idx)
		});
		if (m[1] !== void 0) segments.push({
			isTok: true,
			text: m[1]
		});
		else segments.push({
			isTok: true,
			text: `//${m[2] ?? ""}`
		});
		pos = idx + m[0].length;
	}
	if (pos < source.length) segments.push({
		isTok: false,
		text: source.slice(pos)
	});
	let depth = 0;
	const segDepths = [];
	for (const seg of segments) {
		if (seg.isTok) {
			segDepths.push([]);
			continue;
		}
		const depths = [];
		for (let i = 0; i < seg.text.length; i++) {
			const ch = seg.text[i];
			depths.push(depth);
			if (ch === "(" || ch === "[" || ch === "{") depth++;
			else if (ch === ")" || ch === "]" || ch === "}") {
				if (depth > 0) depth--;
			}
		}
		segDepths.push(depths);
	}
	const splitP2Starts = /* @__PURE__ */ new Set();
	for (let segIdx = 0; segIdx < segments.length; segIdx++) {
		const seg = segments[segIdx];
		if (!seg.isTok) {
			const depths = segDepths[segIdx];
			for (const m of seg.text.matchAll(SPLIT_LHS_REGEX)) {
				const fullIdx = m.index ?? 0;
				if (depths[fullIdx] === 0) {
					const p2Offset = fullIdx + m[0].length - m[3].length;
					splitP2Starts.add(`${segIdx}:${p2Offset}`);
				}
			}
		}
	}
	const directDeclared = /* @__PURE__ */ new Set();
	for (let segIdx = 0; segIdx < segments.length; segIdx++) {
		const seg = segments[segIdx];
		if (!seg.isTok) {
			const depths = segDepths[segIdx];
			for (const m of seg.text.matchAll(DECLARED_LHS_REGEX)) {
				const identOffset = (m.index ?? 0) + m[0].indexOf(m[1]);
				if (depths[identOffset] === 0 && !splitP2Starts.has(`${segIdx}:${identOffset}`)) directDeclared.add(m[1]);
			}
		}
	}
	const declared = new Set(directDeclared);
	for (let segIdx = 0; segIdx < segments.length; segIdx++) {
		const seg = segments[segIdx];
		if (!seg.isTok) {
			const depths = segDepths[segIdx];
			for (const m of seg.text.matchAll(SPLIT_LHS_REGEX)) if (depths[m.index ?? 0] === 0) {
				const p1 = m[1].trim();
				const p2 = m[3];
				if (!directDeclared.has(p1) && !directDeclared.has(p2)) declared.add(p1 + p2);
			}
		}
	}
	const out = [];
	for (const seg of segments) {
		if (seg.isTok) {
			out.push(seg.text);
			continue;
		}
		let text = seg.text.replace(SPLIT_DATA_PATH_REGEX, (full, p1, nl, p2, offset, string) => {
			const rest = string.slice(offset + full.length);
			if (IDENT_ONLY_REGEX.test(p2) && ASSIGN_EQUALS_REGEX.test(rest)) return full;
			return `${p1}${p2}${nl}`;
		});
		text = text.replace(SPLIT_LHS_REGEX, (full, p1Raw, nl, p2) => {
			const p1 = p1Raw.trim();
			if (!directDeclared.has(p1) && !directDeclared.has(p2)) return `${p1Raw}${p2}${nl}`;
			return full;
		});
		text = text.replace(SPLIT_ARG_IDENT_REGEX, (full, prefix, p1, nl, p2) => {
			const joined = p1 + p2;
			if (declared.has(joined) && !declared.has(p1) && !declared.has(p2)) return `${prefix}${joined}${nl}`;
			return full;
		});
		out.push(text);
	}
	return out.join("");
}
function parseExpress(source) {
	const inputStream = CharStream.fromString(normalizeExpressSource(source));
	const lexer = new ExpressLexer(inputStream);
	const errorListener = new ExpressErrorListener();
	lexer.removeErrorListeners();
	lexer.addErrorListener(errorListener);
	const tokenStream = new CommonTokenStream(lexer);
	const parser = new ExpressParser(tokenStream);
	parser.removeErrorListeners();
	parser.addErrorListener(errorListener);
	const tree = parser.program();
	const firstErrorLine = errorListener.errors.length > 0 ? errorListener.errors[0][0] : void 0;
	const statements = new ExpressAstVisitor(firstErrorLine).visit(tree) ?? [];
	return {
		errors: errorListener.errors,
		statements
	};
}

// node_modules/@a2ui/agent/src/inference-formats/express/compiler.js
const SurfaceOperation = {
	CREATE: "createSurface",
	UPDATE_COMPONENTS: "updateComponents",
	DELETE: "deleteSurface",
	UPDATE_DATA: "updateDataModel",
	CALL_FUNC: "callFunction",
	SURFACE: "surface"
};
const ARRAY_INDEX_RE = /^(?:0|[1-9][0-9]*)$/;
const MAX_ARRAY_INDEX = 1e4;
function stripPathPrefix(pathStr) {
	if (pathStr.startsWith("$/")) return pathStr.slice(2);
	if (pathStr.startsWith("$")) return pathStr.slice(1);
	return pathStr;
}
function toJsonPointer(pathStr) {
	return "/" + stripPathPrefix(pathStr);
}
function parseArrayIndex(segment, pathStr) {
	if (!ARRAY_INDEX_RE.test(segment)) throw new ExpressValidationError(`Cannot use non-numeric segment '${segment}' on an array in path '${pathStr}'.`);
	const idx = parseInt(segment, 10);
	if (idx > MAX_ARRAY_INDEX) throw new ExpressValidationError(`Cannot set path '${pathStr}': array index '${segment}' exceeds maximum supported index (${MAX_ARRAY_INDEX}).`);
	return idx;
}
function stepPathContainer(current, segment, nextSegment, pathStr) {
	const isNextIndex = ARRAY_INDEX_RE.test(nextSegment);
	if (!Array.isArray(current)) {
		const existing = current[segment];
		if (existing === void 0 || existing === null) {
			const created = isNextIndex ? [] : {};
			current[segment] = created;
			return created;
		}
		if (typeof existing === "object") return existing;
		throw new ExpressValidationError(`Cannot set path '${pathStr}': segment '${segment}' is a primitive value.`);
	}
	const idx = parseArrayIndex(segment, pathStr);
	while (current.length <= idx) current.push(null);
	const existing = current[idx];
	if (existing === void 0 || existing === null) {
		const created = isNextIndex ? [] : {};
		current[idx] = created;
		return created;
	}
	if (typeof existing === "object") return existing;
	throw new ExpressValidationError(`Cannot set path '${pathStr}': segment '${segment}' is a primitive value.`);
}
const EVENT_KEYWORDS = ["userMessage", "context"];
function itemSlot(slot) {
	const schema = slot?.schema ? slot.helper.resolveItemSchema(slot.schema) : void 0;
	return schema && slot ? {
		schema,
		helper: slot.helper
	} : void 0;
}
function propertySlot(slot, name) {
	const schema = slot?.schema ? slot.helper.resolvePropertySchema(slot.schema, name) : void 0;
	return schema && slot ? {
		schema,
		helper: slot.helper
	} : void 0;
}
function setNestedPath(d, pathStr, val) {
	const cleanPath = stripPathPrefix(pathStr);
	if (!cleanPath) {
		if (!val || typeof val !== "object" || Array.isArray(val)) throw new ExpressValidationError(`Cannot set root data model '${pathStr}' to a non-map value.`);
		for (const k of Object.keys(d)) delete d[k];
		Object.assign(d, val);
		return;
	}
	const keys = cleanPath.split("/");
	let current = d;
	for (let i = 0; i < keys.length - 1; i++) current = stepPathContainer(current, keys[i], keys[i + 1], pathStr);
	const lastKey = keys[keys.length - 1];
	if (!Array.isArray(current)) {
		current[lastKey] = val;
		return;
	}
	const idx = parseArrayIndex(lastKey, pathStr);
	while (current.length <= idx) current.push(null);
	current[idx] = val;
}
function isCheckExpression(val) {
	if (isExpressNode(val, "check")) return true;
	if (Array.isArray(val) && val.length > 0) return val.every(isCheckExpression);
	return false;
}
function resolvesToPath(node, rawSymbols) {
	const seen = /* @__PURE__ */ new Set();
	let current = node;
	while (isExpressNode(current, "variable")) {
		if (seen.has(current.name) || !Object.hasOwn(rawSymbols, current.name)) return false;
		seen.add(current.name);
		current = rawSymbols[current.name];
	}
	return isExpressNode(current, "path");
}
function parseVersionNumbers(v) {
	const norm = normalizeVersionString(v);
	if (!norm) return [
		0,
		0,
		0
	];
	return norm.split("-")[0].split("+")[0].split(".").map((n) => parseInt(n, 10) || 0);
}
function isAtLeastVersion(version, minVersion) {
	const vNums = parseVersionNumbers(version);
	const minNums = parseVersionNumbers(minVersion);
	const len = Math.max(vNums.length, minNums.length);
	for (let i = 0; i < len; i++) {
		const a = vNums[i] ?? 0;
		const b = minNums[i] ?? 0;
		if (a !== b) return a > b;
	}
	return true;
}
function formatErrorMessage(e) {
	if (e instanceof ExpressSyntaxError) return `${e.message} (line ${e.line})`;
	if (e instanceof Error) return e.message;
	return String(e);
}
function formatValue(v) {
	return typeof v === "string" ? v : JSON.stringify(v);
}
function describeExpressValue(val) {
	if (isExpressNode(val, "call")) return `a call to ${val.name}(...)`;
	if (isExpressNode(val, "check")) return `a check (?${val.name})`;
	if (isExpressNode(val, "variable")) return `the variable ${val.name}`;
	if (isExpressNode(val, "path")) return `the data binding $${val.path}`;
	if (isExpressNode(val, "map")) return "a map literal";
	if (isExpressNode(val, "skipped")) return "'_'";
	if (Array.isArray(val)) return "a list";
	if (val === null) return "null";
	return `the ${typeof val} ${JSON.stringify(val)}`;
}
function asAgentToRendererMessage(msg) {
	return msg;
}
function classifySchemaRef(ref) {
	if (typeof ref !== "string") return;
	if (ref.includes("ChildList")) return "ChildList";
	if (ref.includes("Child") || ref.includes("ComponentId")) return "Child";
	if (ref.includes("Action")) return "Action";
}
function crawlPropertyType(schema, helper, visited = /* @__PURE__ */ new Set()) {
	if (!schema || typeof schema !== "object" || visited.has(schema)) return;
	visited.add(schema);
	const s = helper?.dereferenceLocalSchema(schema) ?? schema;
	const direct = classifySchemaRef(s.$ref);
	if (direct) return direct;
	for (const k of [
		"oneOf",
		"anyOf",
		"allOf"
	]) {
		const subList = s[k];
		if (!Array.isArray(subList)) continue;
		for (const sub of subList) {
			const res = crawlPropertyType(sub, helper, visited);
			if (res) return res;
		}
	}
}
function resolvePropertyType(compHelper, propName, propSchema) {
	const fromSchema = crawlPropertyType(propSchema, compHelper);
	if (fromSchema) return fromSchema;
	if (!compHelper.commonTypesLoaded) {
		if (propName === "child") return "Child";
		if (propName === "children") return "ChildList";
	}
}
const OPEN_SENTINEL_RE = /<a2ui(?:\s[^>]*)?>/iy;
const CLOSE_SENTINEL_RE = /<\/a2ui\s*>/iy;
function matchSentinelAt(dslText, pos) {
	if (dslText[pos] !== "<") return;
	OPEN_SENTINEL_RE.lastIndex = pos;
	if (OPEN_SENTINEL_RE.exec(dslText)) return {
		kind: "open",
		end: OPEN_SENTINEL_RE.lastIndex
	};
	CLOSE_SENTINEL_RE.lastIndex = pos;
	if (CLOSE_SENTINEL_RE.exec(dslText)) return {
		kind: "close",
		end: CLOSE_SENTINEL_RE.lastIndex
	};
}
function advanceCommentInSentinelScan(dslText, pos) {
	const n = dslText.length;
	if (dslText.startsWith("//", pos) || dslText[pos] === "#" || dslText.startsWith("--", pos)) {
		const nl = dslText.indexOf("\n", pos);
		const end = nl < 0 ? n : nl;
		let j = pos + (dslText[pos] === "#" ? 1 : 2);
		while (j < end) {
			if (dslText[j] === "<" && matchSentinelAt(dslText, j)?.kind === "close") return j;
			j += 1;
		}
		return end;
	}
	if (dslText.startsWith("/*", pos)) {
		const end = dslText.indexOf("*/", pos + 2);
		return end < 0 ? n : end + 2;
	}
}
function advanceStringInSentinelScan(dslText, pos) {
	const n = dslText.length;
	let isRaw = false;
	let qPos = pos;
	if ((dslText[pos] === "r" || dslText[pos] === "R") && pos + 1 < n && dslText[pos + 1] === "\"" && (pos === 0 || !/[a-zA-Z0-9_]/.test(dslText[pos - 1]))) {
		isRaw = true;
		qPos = pos + 1;
	} else if (dslText[pos] !== "\"") return;
	const triple = dslText.startsWith("\"\"\"", qPos);
	let i = qPos + (triple ? 3 : 1);
	while (i < n) {
		if (!isRaw && dslText[i] === "\\") {
			i += 2;
			continue;
		}
		if (triple && dslText.startsWith("\"\"\"", i)) return i + 3;
		if (!triple && dslText[i] === "\"") return i + 1;
		i += 1;
	}
	return n;
}
function stripSentinelTags(dslText) {
	let hasOpenSentinel = false;
	let scanPos = 0;
	const n = dslText.length;
	while (scanPos < n) {
		const strEnd = advanceStringInSentinelScan(dslText, scanPos);
		if (strEnd !== void 0) {
			scanPos = strEnd;
			continue;
		}
		const cmtEnd = advanceCommentInSentinelScan(dslText, scanPos);
		if (cmtEnd !== void 0) {
			scanPos = cmtEnd;
			continue;
		}
		if (matchSentinelAt(dslText, scanPos)?.kind === "open") {
			hasOpenSentinel = true;
			break;
		}
		scanPos += 1;
	}
	const out = [];
	let insideA2ui = !hasOpenSentinel;
	let i = 0;
	let segStart = insideA2ui ? 0 : -1;
	while (i < n) {
		const strEnd = advanceStringInSentinelScan(dslText, i);
		if (strEnd !== void 0) {
			i = strEnd;
			continue;
		}
		const cmtEnd = advanceCommentInSentinelScan(dslText, i);
		if (cmtEnd !== void 0) {
			i = cmtEnd;
			continue;
		}
		const m = matchSentinelAt(dslText, i);
		if (m) {
			if (m.kind === "open") {
				if (insideA2ui && segStart >= 0) out.push(dslText.slice(segStart, i));
				insideA2ui = true;
				segStart = m.end;
			} else {
				if (insideA2ui && segStart >= 0) out.push(dslText.slice(segStart, i));
				insideA2ui = false;
				segStart = -1;
			}
			i = m.end;
			continue;
		}
		i += 1;
	}
	if (insideA2ui && segStart >= 0 && segStart < n) out.push(dslText.slice(segStart));
	return out.join("");
}
var PendingVariableError = class extends Error {
	constructor(varName) {
		super(`Pending variable '${varName}'.`);
		this.varName = varName;
		this.name = "PendingVariableError";
	}
};
var CompileContext = class {
	constructor(keys, version, allowPending = false) {
		this.extraComponents = [];
		this.generatedIds = /* @__PURE__ */ new Set();
		this.inlineCounter = 0;
		this.callCounter = 0;
		this.activeBoundPaths = /* @__PURE__ */ new Map();
		this.resolving = /* @__PURE__ */ new Set();
		this.referencedVars = /* @__PURE__ */ new Set();
		this.keys = keys;
		this.version = version;
		this.allowPending = allowPending;
	}
};
var SurfaceScope = class {
	constructor(surfaceId, sendDataModel, update = false, hasSurfaceDirective = false, rawExtensions) {
		this.rawSymbols = {};
		this.dataPathAssignments = {};
		this.surfaceId = surfaceId;
		this.sendDataModel = sendDataModel;
		this.update = update;
		this.hasSurfaceDirective = hasSurfaceDirective;
		this.rawExtensions = rawExtensions;
	}
};
var ExpressCompiler = class {
	constructor(catalogs, version) {
		this.systemFunctionHelpers = /* @__PURE__ */ new Map();
		this.catalogs = toCatalogList(catalogs);
		this.version = resolveExpressVersion(this.catalogs, version);
		this.helpers = buildSchemaHelpers(this.catalogs, this.version);
	}
	definesComponent(name, explicitCatalogId) {
		if (typeof explicitCatalogId === "string" && this.helpers.has(explicitCatalogId)) return this.helpers.get(explicitCatalogId).components.has(name);
		return catalogsDefining(this.helpers, "component", name).length > 0;
	}
	definesFunction(name, explicitCatalogId) {
		if (name.startsWith("@")) return true;
		if (explicitCatalogId !== void 0) return typeof explicitCatalogId === "string" && (this.helpers.get(explicitCatalogId)?.functions.has(name) ?? false);
		return catalogsDefining(this.helpers, "function", name).length > 0;
	}
	resolveSymbol(kind, name, explicitCatalogId, targetMajorMinor) {
		const label = kind === "component" ? "Component" : "Function";
		if (explicitCatalogId !== void 0) {
			if (targetMajorMinor[0] < 1) throw new ExpressValidationError("catalogId on a component or function call is only supported in A2UI v1.0 or later.");
			if (typeof explicitCatalogId !== "string" || !explicitCatalogId) throw new ExpressValidationError(`catalogId on ${kind} '${name}' must be a non-empty string.`);
			const helper = this.helpers.get(explicitCatalogId);
			if (!helper) throw unknownCatalogError(`${label} '${name}'`, explicitCatalogId, this.catalogs);
			if (!(kind === "component" ? helper.components : helper.functions).has(name)) throw unknownSymbolError(kind, name, explicitCatalogId, this.helpers);
			return {
				helper,
				catalogId: explicitCatalogId
			};
		}
		const matches = catalogsDefining(this.helpers, kind, name);
		if (matches.length > 1) {
			const ids = matches.map((c) => `'${c}'`).join(", ");
			throw new ExpressValidationError(`${label} '${name}' is defined in several catalogs: ${ids}. Name the catalog to use with a catalogId argument.`);
		}
		if (matches.length === 0) throw unknownSymbolError(kind, name, void 0, this.helpers);
		const cid = matches[0];
		return {
			helper: this.helpers.get(cid),
			catalogId: this.catalogs.length > 1 ? cid : void 0
		};
	}
	parseSurfaceCall(callVal, targetMajorMinor) {
		const args = callVal.args;
		const kwargs = callVal.kwargs;
		if (args.length === 0) throw new ExpressValidationError("surface() requires at least 1 argument: surface(\"surface_id\").");
		if (args.length > 2) throw new ExpressValidationError("surface() takes at most 2 positional arguments: surface(id) or surface(id, catalogId).");
		const surfaceId = args[0];
		if (typeof surfaceId !== "string") throw new ExpressValidationError("The first argument to surface() must be a string literal.");
		let catalogId = "";
		if (args.length === 2) {
			if ("catalogId" in kwargs) throw new ExpressValidationError("Duplicate catalogId in surface(): specified both positionally and as a keyword argument.");
			if (typeof args[1] !== "string") throw new ExpressValidationError("The second argument to surface() must be a catalog ID string.");
			catalogId = args[1];
		}
		let sendDataModel;
		let update = false;
		let rawExtensions;
		for (const [k, val] of Object.entries(kwargs)) if (k === "catalogId") {
			if (typeof val !== "string") throw new ExpressValidationError("The catalogId argument to surface() must be a string.");
			catalogId = val;
		} else if (k === "sendDataModel") {
			if (typeof val !== "boolean") throw new ExpressValidationError("The sendDataModel argument to surface() must be a boolean.");
			sendDataModel = val;
		} else if (k === "update") {
			if (typeof val !== "boolean") throw new ExpressValidationError("The update argument to surface() must be a boolean.");
			update = val;
		} else if (k === "extensions") {
			if (targetMajorMinor[0] < 1) throw new ExpressValidationError("extensions on surface() is only supported in A2UI v1.0 or later.");
			rawExtensions = val;
		} else throw new ExpressValidationError(`Unknown keyword argument '${k}' in surface().`);
		if (update && rawExtensions !== void 0) throw new ExpressValidationError("surface() with update=true does not accept extensions.");
		if (catalogId) {
			if (this.catalogs.length > 1) throw new ExpressValidationError(`surface() names catalog '${catalogId}', but a surface names no catalog when several catalogs are active. Component and function names resolve across the active catalogs, or take catalogId="..." when shared.`);
			if (catalogId !== this.catalogs[0].id) throw unknownCatalogError(`Surface '${surfaceId}'`, catalogId, this.catalogs);
		}
		return {
			surfaceId,
			catalogId,
			sendDataModel,
			update,
			rawExtensions
		};
	}
	resolveAstVar(node, rawSymbols, ctx, seen) {
		let cur = node;
		while (isExpressNode(cur, "variable")) {
			const refName = cur.name;
			ctx.referencedVars.add(refName);
			if (seen.has(refName)) throw new ExpressValidationError(`Variable '${refName}' refers to itself through its own value.`);
			if (!Object.hasOwn(rawSymbols, refName)) {
				if (ctx.allowPending) throw new PendingVariableError(refName);
				throw new ExpressValidationError(`Undefined variable '${refName}'.`);
			}
			seen.add(refName);
			cur = rawSymbols[refName];
		}
		return cur;
	}
	checkExtensionsAst(node, rawSymbols, ctx, subject, seen) {
		const resolved = this.resolveAstVar(node, rawSymbols, ctx, new Set(seen));
		if (isExpressNode(resolved, "map")) for (const v of Object.values(resolved.entries)) this.checkExtensionsAst(v, rawSymbols, ctx, subject, seen);
		else if (Array.isArray(resolved)) for (const item of resolved) this.checkExtensionsAst(item, rawSymbols, ctx, subject, seen);
		else if (isExpressNode(resolved, "call")) {
			const catId = resolved.kwargs.catalogId;
			if (this.definesComponent(resolved.name, catId)) throw new ExpressValidationError(`extensions on ${subject} cannot contain component '${resolved.name}'.`);
			if (catId === void 0 && (resolved.name === "Event" || resolved.name === "_template" || resolved.name === "surface" || resolved.name === "deleteSurface")) throw new ExpressValidationError(`extensions on ${subject} cannot contain '${resolved.name}()'.`);
			for (const arg of resolved.args) this.checkExtensionsAst(arg, rawSymbols, ctx, subject, seen);
			for (const kwVal of Object.values(resolved.kwargs)) this.checkExtensionsAst(kwVal, rawSymbols, ctx, subject, seen);
		}
	}
	compileExtensionsMap(rawExt, rawSymbols, compIds, ctx, targetMajorMinor, subject) {
		const top = this.resolveAstVar(rawExt, rawSymbols, ctx, /* @__PURE__ */ new Set());
		if (!isExpressNode(top, "map")) throw new ExpressValidationError(`extensions on ${subject} must be a map.`);
		this.checkExtensionsAst(top, rawSymbols, ctx, subject, /* @__PURE__ */ new Set());
		const compiled = this._compileValue(rawExt, rawSymbols, compIds, ctx, targetMajorMinor, false);
		if (!compiled || typeof compiled !== "object" || Array.isArray(compiled)) throw new ExpressValidationError(`extensions on ${subject} must be a map.`);
		const record = compiled;
		for (const extKey of Object.keys(record)) if (!isValidUax31Identifier(extKey)) throw new ExpressValidationError(`Extension key '${extKey}' on ${subject} is not a valid UAX 31 identifier.`);
		return record;
	}
	parseStatements(dslText, isFinal, stripSentinels = true) {
		const dslBody = stripSentinels ? stripSentinelTags(dslText) : dslText;
		try {
			const parsed = parseExpress(dslBody);
			if (isFinal && parsed.errors.length > 0) {
				const [line, col, msg, isLexer] = parsed.errors[0];
				throw new ExpressSyntaxError(`Syntax error at line ${line}:${col}: ${msg}`, line, col, isLexer);
			}
			return parsed.statements;
		} catch (e) {
			if (!isFinal) return [];
			if (e instanceof ExpressSyntaxError && e.isLexer) throw e;
			const innerMsg = formatErrorMessage(e);
			const parseErr = new ExpressParseError(`Failed to parse expression: ${innerMsg}`);
			parseErr.cause = e;
			throw parseErr;
		}
	}
	buildUnits(statements, surfaceId, targetMajorMinor) {
		const units = [];
		let currentScope = null;
		for (const stmt of statements) {
			const [stmtType, ...stmtArgs] = stmt;
			if (stmtType === "EXPR") currentScope = this.appendExprUnit(stmtArgs[0], currentScope, units, targetMajorMinor);
			else if (stmtType === "ASSIGN") {
				const [varName, parsedVal] = stmtArgs;
				if (currentScope === null) {
					currentScope = new SurfaceScope(surfaceId);
					units.push({
						kind: "scope",
						scope: currentScope
					});
				}
				this.assignToScope(currentScope, varName, parsedVal);
			}
		}
		return units;
	}
	appendExprUnit(parsedVal, currentScope, units, targetMajorMinor) {
		if (!isExpressNode(parsedVal, "call")) return currentScope;
		if (parsedVal.name === "surface") {
			const parsed = this.parseSurfaceCall(parsedVal, targetMajorMinor);
			const nextScope = new SurfaceScope(parsed.surfaceId, parsed.sendDataModel, parsed.update, true, parsed.rawExtensions);
			units.push({
				kind: "scope",
				scope: nextScope
			});
			return nextScope;
		}
		if (parsedVal.name === "deleteSurface") {
			units.push({
				kind: "delete",
				surfaceId: this.parseDeleteSurfaceId(parsedVal)
			});
			return currentScope;
		}
		units.push({
			kind: "call",
			stmt: parsedVal,
			scope: currentScope
		});
		return currentScope;
	}
	assignToScope(scope, varName, parsedVal) {
		if (varName.startsWith("$")) {
			delete scope.dataPathAssignments[varName];
			scope.dataPathAssignments[varName] = parsedVal;
		} else setOwnEntry(scope.rawSymbols, varName, parsedVal);
	}
	parseDeleteSurfaceId(parsedVal) {
		const args = parsedVal.args;
		const kwargs = parsedVal.kwargs;
		if (args.length > 0 && typeof args[0] === "string") return args[0];
		if (typeof kwargs.surfaceId === "string") return kwargs.surfaceId;
		throw new ExpressValidationError("deleteSurface() requires the id of the surface to delete.");
	}
	compileStandaloneCall(stmt, scope, ctx, targetVersion, targetMajorMinor) {
		if (targetMajorMinor[0] === 0 && targetMajorMinor[1] <= 9) throw new ExpressValidationError("Standalone function calls are not supported in A2UI v0.9");
		ctx.callCounter += 1;
		const rawSyms = scope ? scope.rawSymbols : {};
		const [compiledVal, explicitCallId] = this.compileFunctionCall(stmt, rawSyms, /* @__PURE__ */ new Map(), ctx, targetMajorMinor, false, true);
		const callFunction = {
			catalogId: compiledVal.catalogId ?? this.catalogs[0].id,
			...compiledVal
		};
		return asAgentToRendererMessage({
			version: targetVersion,
			callRendererFunction: {
				functionCallId: explicitCallId ?? `call_${ctx.callCounter}`,
				callFunction
			}
		});
	}
	collectComponentIds(scope, targetMajorMinor) {
		const compIds = /* @__PURE__ */ new Map();
		const seenIds = /* @__PURE__ */ new Set();
		for (const [varName, ast] of Object.entries(scope.rawSymbols)) {
			if (!isExpressNode(ast, "call")) continue;
			const compName = ast.name;
			const explicitId = ast.kwargs.id;
			if (explicitId !== void 0) {
				if (typeof explicitId !== "string" || explicitId.length === 0) throw new ExpressValidationError(`id on component '${compName}' must be a non-empty string.`);
				if (targetMajorMinor[0] >= 1 && !isValidUax31Identifier(explicitId)) throw new ExpressValidationError(`Component id '${explicitId}' on '${compName}' is not a valid UAX 31 identifier.`);
			}
			if (this.definesComponent(compName, ast.kwargs.catalogId)) {
				const resolvedId = explicitId ?? varName;
				if (seenIds.has(resolvedId)) throw new ExpressIdCollisionError(resolvedId);
				seenIds.add(resolvedId);
				compIds.set(varName, resolvedId);
			}
		}
		return compIds;
	}
	compileSurfaceMetadata(scope, compIds, ctx, targetMajorMinor) {
		if (scope.rawExtensions === void 0) return;
		return { extensions: this.compileExtensionsMap(scope.rawExtensions, scope.rawSymbols, compIds, ctx, targetMajorMinor, `surface '${scope.surfaceId}'`) };
	}
	buildCreateMessages(scope, compiledComponents, dataModel, targetVersion, metadata) {
		const scopeSurfId = scope.surfaceId;
		const catalogId = surfaceCatalogId(this.catalogs);
		const createPayload = { surfaceId: scopeSurfId };
		if (catalogId !== void 0) createPayload.catalogId = catalogId;
		if (scope.sendDataModel !== void 0) createPayload.sendDataModel = scope.sendDataModel;
		if (isAtLeastVersion(targetVersion, "v1.0")) {
			createPayload.components = compiledComponents;
			if (Object.keys(dataModel).length > 0) createPayload.dataModel = dataModel;
			if (metadata !== void 0) createPayload.metadata = metadata;
			return [asAgentToRendererMessage({
				version: targetVersion,
				[SurfaceOperation.CREATE]: createPayload
			})];
		}
		const resultMessages = [asAgentToRendererMessage({
			version: targetVersion,
			[SurfaceOperation.CREATE]: createPayload
		}), asAgentToRendererMessage({
			version: targetVersion,
			[SurfaceOperation.UPDATE_COMPONENTS]: {
				surfaceId: scopeSurfId,
				components: compiledComponents
			}
		})];
		if (Object.keys(dataModel).length > 0) resultMessages.push(asAgentToRendererMessage({
			version: targetVersion,
			[SurfaceOperation.UPDATE_DATA]: {
				surfaceId: scopeSurfId,
				path: "/",
				value: dataModel
			}
		}));
		return resultMessages;
	}
	compileAstNodeForSession(varName, ast, rawSymbols, compIds, ctx, targetMajorMinor) {
		return this._compileAstNode(varName, ast, rawSymbols, compIds, ctx, targetMajorMinor);
	}
	compileDataValue(scope, astVal, compIds, ctx, targetMajorMinor) {
		return this._compileValue(astVal, scope.rawSymbols, compIds, ctx, targetMajorMinor, false);
	}
	compile(dslText, surfaceId = "default_surface", isFinal = true, version) {
		const targetVersion = version ? resolveExpressVersion(this.catalogs, version) : this.version;
		const vNums = parseVersionNumbers(targetVersion);
		const targetMajorMinor = [vNums[0] ?? 0, vNums[1] ?? 0];
		if (this.catalogs.length > 1 && targetMajorMinor[0] < 1) throw new A2uiCatalogError(`Several catalogs need A2UI v1.0 or later, where components and function calls carry their own catalogId, but got '${targetVersion}'.`);
		const defaultKeys = targetMajorMinor[0] >= 1 ? {
			path: "@path",
			call: "@call"
		} : {
			path: "path",
			call: "call"
		};
		const ctx = new CompileContext(defaultKeys, targetVersion);
		const statements = this.parseStatements(dslText, isFinal);
		const units = this.buildUnits(statements, surfaceId, targetMajorMinor);
		if (units.length === 0) throw new ExpressUndefinedRootError("root");
		const resultMessages = [];
		for (const unit of units) if (unit.kind === "delete") resultMessages.push(asAgentToRendererMessage({
			version: targetVersion,
			[SurfaceOperation.DELETE]: { surfaceId: unit.surfaceId }
		}));
		else if (unit.kind === "call") resultMessages.push(this.compileStandaloneCall(unit.stmt, unit.scope, ctx, targetVersion, targetMajorMinor));
		else resultMessages.push(...this.compileScope(unit.scope, ctx, targetVersion, targetMajorMinor));
		return resultMessages;
	}
	compileScope(scope, ctx, targetVersion, targetMajorMinor) {
		ctx.generatedIds.clear();
		const compIds = this.collectComponentIds(scope, targetMajorMinor);
		const compiledComponents = [];
		for (const [varName, ast] of Object.entries(scope.rawSymbols)) {
			const compDict = this._compileAstNode(varName, ast, scope.rawSymbols, compIds, ctx, targetMajorMinor);
			if (compDict) compiledComponents.push(compDict);
		}
		compiledComponents.push(...ctx.extraComponents);
		ctx.extraComponents = [];
		const hasRootComponent = compiledComponents.some((c) => c.id === "root");
		if (scope.update || !hasRootComponent) {
			if (scope.rawExtensions !== void 0) throw new ExpressValidationError("surface() extensions require a surface-creating scope with a root component.");
			return this.compileUpdateScope(scope, compiledComponents, compIds, ctx, targetVersion, targetMajorMinor);
		}
		const dataModel = {};
		for (const [pathName, astVal] of Object.entries(scope.dataPathAssignments)) setNestedPath(dataModel, pathName, this._compileValue(astVal, scope.rawSymbols, compIds, ctx, targetMajorMinor, false));
		const metadata = this.compileSurfaceMetadata(scope, compIds, ctx, targetMajorMinor);
		return this.buildCreateMessages(scope, compiledComponents, dataModel, targetVersion, metadata);
	}
	compileUpdateScope(scope, compiledComponents, compIds, ctx, targetVersion, targetMajorMinor) {
		const dataUpdates = [];
		for (const [pathName, astVal] of Object.entries(scope.dataPathAssignments)) {
			const pointer = toJsonPointer(pathName);
			const compiledVal = this._compileValue(astVal, scope.rawSymbols, compIds, ctx, targetMajorMinor, false);
			if (pointer === "/" && (!compiledVal || typeof compiledVal !== "object" || Array.isArray(compiledVal))) throw new ExpressValidationError("Cannot assign a non-map value to the root data path '$/'.");
			dataUpdates.push(asAgentToRendererMessage({
				version: targetVersion,
				[SurfaceOperation.UPDATE_DATA]: {
					surfaceId: scope.surfaceId,
					path: pointer,
					value: compiledVal
				}
			}));
		}
		if (compiledComponents.length === 0) {
			if (dataUpdates.length > 0) return dataUpdates;
			throw new ExpressUndefinedRootError("root");
		}
		return [asAgentToRendererMessage({
			version: targetVersion,
			[SurfaceOperation.UPDATE_COMPONENTS]: {
				surfaceId: scope.surfaceId,
				components: compiledComponents
			}
		}), ...dataUpdates];
	}
	_compileAstNode(varName, ast, rawSymbols, compIds, ctx, targetMajorMinor) {
		if (!isExpressNode(ast, "call")) return null;
		if (ast.name.startsWith("@")) {
			this.systemFunctionHelper(ast.name, ast.kwargs, ctx.version);
			return null;
		}
		const compName = ast.name;
		const args = ast.args;
		const rawKwargs = { ...ast.kwargs };
		const explicitCatalogId = rawKwargs.catalogId;
		delete rawKwargs.catalogId;
		const explicitId = rawKwargs.id;
		delete rawKwargs.id;
		if (explicitId !== void 0) {
			if (typeof explicitId !== "string" || explicitId.length === 0) throw new ExpressValidationError(`id on component '${compName}' must be a non-empty string.`);
			if (targetMajorMinor[0] >= 1 && !isValidUax31Identifier(explicitId)) throw new ExpressValidationError(`Component id '${explicitId}' on '${compName}' is not a valid UAX 31 identifier.`);
		}
		if (!this.definesComponent(compName, explicitCatalogId) && (explicitCatalogId === void 0 && (compName === "Event" || compName === "_template" || compName === "surface" || compName === "deleteSurface") || this.definesFunction(compName, explicitCatalogId))) return null;
		const { helper: compHelper, catalogId: resolvedCatalogId } = this.resolveSymbol("component", compName, explicitCatalogId, targetMajorMinor);
		const compId = explicitId ?? compIds.get(varName) ?? varName;
		const properties = compHelper.getComponentProperties(compName);
		const rawExtensions = !properties.includes("extensions") ? rawKwargs.extensions : void 0;
		if (!properties.includes("extensions")) delete rawKwargs.extensions;
		const atLeastV10 = targetMajorMinor[0] >= 1;
		const compDict = {
			id: compId,
			component: compName
		};
		if (resolvedCatalogId !== void 0) compDict[envelopeKey("catalogId", atLeastV10)] = resolvedCatalogId;
		if (rawExtensions !== void 0) {
			if (!atLeastV10) throw new ExpressValidationError(`extensions on component '${compName}' is only supported in A2UI v1.0 or later.`);
			const compiledExt = this.compileExtensionsMap(rawExtensions, rawSymbols, compIds, ctx, targetMajorMinor, `component '${compName}'`);
			compDict[envelopeKey("metadata", atLeastV10)] = { extensions: compiledExt };
		}
		const checkPropName = compHelper.getCheckRuleProperty(compName);
		const customEnvelope = compHelper.getCustomEnvelopeProperties(compName);
		const nonCheckProperties = checkPropName && !customEnvelope.has(checkPropName) ? properties.filter((p) => p !== checkPropName) : properties;
		const rawChecks = [];
		const propArgPairs = [];
		let propIdx = 0;
		const posArgs = [];
		for (const arg of args) {
			if (isCheckExpression(arg)) {
				if (Array.isArray(arg)) rawChecks.push(...arg);
				else rawChecks.push(arg);
				continue;
			}
			posArgs.push(arg);
		}
		const requiredProps = compHelper.getComponentRequired(compName);
		for (let argIdx = 0; argIdx < posArgs.length; argIdx++) {
			const arg = posArgs[argIdx];
			if (propIdx >= nonCheckProperties.length) throw new ExpressValidationError(`${compName} takes at most ${nonCheckProperties.length} positional arguments (${nonCheckProperties.join(", ")}), but component '${compId}' passes ${posArgs.length}.`);
			if (typeof arg === "number" && !compHelper.acceptsNumber(compHelper.getPropertySchema(compName, nonCheckProperties[propIdx]))) {
				let moved = false;
				if (argIdx === posArgs.length - 1) {
					const numericLater = [];
					for (let laterIdx = propIdx + 1; laterIdx < nonCheckProperties.length; laterIdx++) {
						const laterProp = nonCheckProperties[laterIdx];
						if (!(laterProp in rawKwargs) && compHelper.acceptsNumber(compHelper.getPropertySchema(compName, laterProp))) numericLater.push(laterIdx);
					}
					if (numericLater.length === 1) {
						const targetIdx = numericLater[0];
						let allOptionalEnums = true;
						for (let idx = propIdx; idx < targetIdx; idx++) {
							const skippedProp = nonCheckProperties[idx];
							if (requiredProps.includes(skippedProp) || !compHelper.getPropertyEnum(compName, skippedProp)?.length) {
								allOptionalEnums = false;
								break;
							}
						}
						if (allOptionalEnums) {
							propIdx = targetIdx;
							moved = true;
						}
					}
				}
				if (!moved && !requiredProps.includes(nonCheckProperties[propIdx]) && compHelper.commonTypesLoaded) throw new ExpressValidationError(`Positional argument ${argIdx + 1} for component '${compName}' is a number, which is not valid for optional property '${nonCheckProperties[propIdx]}'.`);
			}
			propArgPairs.push([nonCheckProperties[propIdx], arg]);
			propIdx += 1;
		}
		for (const [k, v] of Object.entries(rawKwargs)) {
			if (isCheckExpression(v)) {
				if (Array.isArray(v)) rawChecks.push(...v);
				else rawChecks.push(v);
				continue;
			}
			propArgPairs.push([k, v]);
		}
		const seenProperties = /* @__PURE__ */ new Set();
		const boundPaths = /* @__PURE__ */ new Map();
		for (const [propName, arg] of propArgPairs) {
			if (!properties.includes(propName)) throw new ExpressUnknownPropertyError(compName, propName, properties);
			if (seenProperties.has(propName)) throw new ExpressDuplicatePropertyError(compName, propName);
			seenProperties.add(propName);
			if (isExpressNode(arg, "skipped")) {
				compDict[propName] = null;
				continue;
			}
			const propSchema = compHelper.getPropertySchema(compName, propName);
			const propType = resolvePropertyType(compHelper, propName, propSchema);
			const isAction = isActionSlot(propSchema, compHelper);
			let mappedVal = this._compileValue(arg, rawSymbols, compIds, ctx, targetMajorMinor, isAction, {
				parentId: compId,
				property: propName
			}, propType === "Child", propType === "ChildList" && Array.isArray(arg), {
				schema: propSchema,
				helper: compHelper
			});
			if (propSchema) this._checkDataBindings(compName, propName, arg, propSchema, compHelper, rawSymbols);
			if (propSchema && Array.isArray(mappedVal) && expectsOptionObjects(propSchema, compHelper)) mappedVal = mappedVal.map((opt) => typeof opt === "string" ? {
				label: opt,
				value: opt
			} : opt);
			const enumVals = compHelper.getPropertyEnum(compName, propName);
			if (enumVals && !(mappedVal && typeof mappedVal === "object") && !enumVals.includes(mappedVal)) {
				const pyListStr = `[${enumVals.map((e) => `'${e}'`).join(", ")}]`;
				throw new ExpressValidationError(`Value '${mappedVal}' is not a valid enum choice for property '${propName}' of component '${compName}'. Allowed values are: ${pyListStr}`);
			}
			compDict[propName] = mappedVal;
			if (resolvesToPath(arg, rawSymbols)) boundPaths.set(propName, mappedVal);
		}
		for (const reqProp of requiredProps) {
			if (reqProp === "id" || reqProp === "component" || reqProp === "checks" && !customEnvelope.has("checks") || reqProp === "@checks") continue;
			if (!seenProperties.has(reqProp)) throw new ExpressMissingRequiredPropertyError(compName, reqProp);
		}
		ctx.activeBoundPaths = boundPaths;
		if (rawChecks.length > 0) {
			if (!checkPropName) throw new ExpressValidationError(`Component '${compName}' does not accept checks.`, "Remove the check expressions, or use a component whose schema declares a list of CheckRule.");
			const compiledChecks = [];
			for (const rc of rawChecks) if (isExpressNode(rc, "check")) compiledChecks.push(this.compileCheckCall(rc, rawSymbols, compIds, ctx, targetMajorMinor, false));
			if (compiledChecks.length > 0) {
				const wireCheckKey = checkPropName === "checks" ? envelopeKey("checks", atLeastV10) : checkPropName;
				compDict[wireCheckKey] = compiledChecks;
			}
		}
		ctx.activeBoundPaths = /* @__PURE__ */ new Map();
		const result = {};
		for (const [k, v] of Object.entries(compDict)) if (v !== null && v !== void 0) result[k] = v;
		return result;
	}
	compileCheckCall(rc, rawSymbols, compIds, ctx, targetMajorMinor, isAction = false) {
		const checkName = rc.name;
		const rawArgs = rc.args;
		const remainingArgs = [];
		let checkCatalogId = void 0;
		for (const arg of rawArgs) {
			if (isExpressNode(arg, "map") && Object.hasOwn(arg.entries, "catalogId")) {
				const otherKeys = Object.keys(arg.entries).filter((k) => k !== "catalogId");
				if (otherKeys.length > 0) throw new ExpressValidationError(`Unsupported key(s) in check options for '?${checkName}': ${otherKeys.join(", ")}. Only 'catalogId' is allowed.`);
				if (checkCatalogId !== void 0 && checkCatalogId !== arg.entries.catalogId) throw new ExpressValidationError(`Check '?${checkName}' specifies conflicting catalogId values.`);
				checkCatalogId = arg.entries.catalogId;
				continue;
			}
			remainingArgs.push(arg);
		}
		const { helper: checkHelper } = this.resolveSymbol("function", checkName, checkCatalogId, targetMajorMinor);
		const checkProps = checkHelper.getFunctionProperties(checkName);
		let messageVal = `${checkName.charAt(0).toUpperCase() + checkName.slice(1)} check failed`;
		const callArgs = [];
		let isValueInjected = false;
		if (checkProps.length > 0) {
			const first = checkProps[0];
			if (!(remainingArgs.length > 0 && isExpressNode(remainingArgs[0], "path"))) {
				const bound = ctx.activeBoundPaths.get(first);
				if (bound) {
					const rawPath = String(bound[ctx.keys.path] ?? "");
					callArgs.push({
						kind: "path",
						path: rawPath
					});
					isValueInjected = true;
				}
			}
		}
		const startPropIdx = isValueInjected ? 1 : 0;
		for (let cIdx = 0; cIdx < remainingArgs.length; cIdx++) {
			const cArg = remainingArgs[cIdx];
			const propTargetIdx = cIdx + startPropIdx;
			if (propTargetIdx < checkProps.length) {
				const propName = checkProps[propTargetIdx];
				const propSchema = checkHelper.getFunctionPropertySchema(checkName, propName);
				let isMessage = false;
				if (typeof cArg === "string" && propSchema) {
					const expectedType = propSchema.type;
					if (expectedType === "integer" || expectedType === "number" || expectedType === "boolean") isMessage = true;
				}
				if (isMessage) {
					messageVal = cArg;
					break;
				}
				callArgs.push(cArg);
			} else if (typeof cArg === "string") messageVal = cArg;
		}
		const innerKwargs = {};
		if (checkCatalogId !== void 0) innerKwargs.catalogId = checkCatalogId;
		const conditionCall = {
			kind: "call",
			name: checkName,
			args: callArgs,
			kwargs: innerKwargs
		};
		const [condition] = this.compileFunctionCall(conditionCall, rawSymbols, compIds, ctx, targetMajorMinor, isAction, false);
		return {
			condition,
			message: messageVal
		};
	}
	compileFunctionCall(callVal, rawSymbols, compIds, ctx, targetMajorMinor, isAction = false, allowCallId = false) {
		const fnName = callVal.name;
		const fnArgs = callVal.args;
		const fnKwargs = { ...callVal.kwargs };
		if (fnName.startsWith("@")) {
			if (allowCallId) throw new ExpressValidationError(`System function '${fnName}' cannot be called as a standalone statement, since a renderer function call names a catalog function.`);
			return [this.compileSystemCall(fnName, fnArgs, fnKwargs, rawSymbols, compIds, ctx, targetMajorMinor, isAction), void 0];
		}
		const explicitCatalogId = fnKwargs.catalogId;
		delete fnKwargs.catalogId;
		let explicitCallId;
		if (allowCallId && "functionCallId" in fnKwargs) {
			const rawCallId = fnKwargs.functionCallId;
			delete fnKwargs.functionCallId;
			if (typeof rawCallId !== "string" || !rawCallId) throw new ExpressValidationError(`functionCallId on function '${fnName}' must be a non-empty string.`);
			explicitCallId = rawCallId;
		}
		const { helper: fnHelper, catalogId: resolvedCatalogId } = this.resolveSymbol("function", fnName, explicitCatalogId, targetMajorMinor);
		const compiledArgs = this.compileCallArgs(fnHelper, fnName, fnArgs, fnKwargs, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
		const res = { [fnHelper.keys.call]: fnName };
		if (resolvedCatalogId !== void 0) res.catalogId = resolvedCatalogId;
		res.args = compiledArgs;
		return [res, explicitCallId];
	}
	compileSystemCall(fnName, fnArgs, fnKwargs, rawSymbols, compIds, ctx, targetMajorMinor, isAction) {
		const helper = this.systemFunctionHelper(fnName, fnKwargs, ctx.version);
		const compiledArgs = this.compileCallArgs(helper, fnName, fnArgs, fnKwargs, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
		const res = { [ctx.keys.call]: fnName };
		if (Object.keys(compiledArgs).length > 0) res.args = compiledArgs;
		return res;
	}
	systemFunctionHelper(fnName, fnKwargs, version) {
		let helper;
		if (version === this.version) helper = this.helpers.values().next().value;
		else {
			helper = this.systemFunctionHelpers.get(version);
			if (!helper) {
				helper = new CatalogSchemaHelper(this.catalogs[0], version);
				this.systemFunctionHelpers.set(version, helper);
			}
		}
		if (!helper.systemFunctions.has(fnName)) {
			const known = [...helper.systemFunctions.keys()].sort();
			throw new ExpressValidationError(`Unknown system function '${fnName}' in A2UI ${version}. System functions: ${known.length ? known.join(", ") : "none"}.`);
		}
		if ("catalogId" in fnKwargs) throw new ExpressValidationError(`System function '${fnName}' is defined by the protocol, not a catalog, so it takes no catalogId.`);
		return helper;
	}
	compileCallArgs(fnHelper, fnName, fnArgs, fnKwargs, rawSymbols, compIds, ctx, targetMajorMinor, isAction) {
		const fnProps = fnHelper.getFunctionProperties(fnName);
		const compiledArgs = {};
		for (let idx = 0; idx < fnArgs.length; idx++) {
			const arg = fnArgs[idx];
			if (idx < fnProps.length) {
				if (isExpressNode(arg, "skipped")) continue;
				const valItem = this._compileValue(arg, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
				if (valItem !== void 0 && valItem !== null) compiledArgs[fnProps[idx]] = valItem;
			}
		}
		for (const [k, v] of Object.entries(fnKwargs)) {
			if (!fnProps.includes(k)) throw new ExpressInvalidParamError(fnName, k, fnProps);
			if (k in compiledArgs) throw new ExpressDuplicateParamError(fnName, k);
			if (isExpressNode(v, "skipped")) continue;
			const valItem = this._compileValue(v, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
			if (valItem !== void 0 && valItem !== null) compiledArgs[k] = valItem;
		}
		return compiledArgs;
	}
	compileEventCall(callVal, rawSymbols, compIds, ctx, targetMajorMinor) {
		const fnArgs = callVal.args;
		const fnKwargs = callVal.kwargs;
		const compile = (node) => this._compileValue(node, rawSymbols, compIds, ctx, targetMajorMinor, false);
		if (fnArgs.length > 2) throw new ExpressValidationError(`Event accepts at most 2 positional arguments (name, context), got ${fnArgs.length}.`);
		for (const key of Object.keys(fnKwargs)) if (!EVENT_KEYWORDS.includes(key)) throw new ExpressInvalidParamError("Event", key, [...EVENT_KEYWORDS]);
		if (fnArgs.length === 2 && Object.hasOwn(fnKwargs, "context")) throw new ExpressDuplicateParamError("Event", "context");
		const event = { name: fnArgs.length > 0 ? compile(fnArgs[0]) : "" };
		if (Object.hasOwn(fnKwargs, "userMessage")) {
			if (targetMajorMinor[0] < 1) throw new ExpressValidationError(`Event userMessage requires protocol v1.0 or later; the target version ${targetMajorMinor[0]}.${targetMajorMinor[1]} has no userMessage field.`);
			const userMessage = compile(fnKwargs.userMessage);
			const isBindingOrCall = userMessage !== null && typeof userMessage === "object" && !Array.isArray(userMessage) && (Object.hasOwn(userMessage, ctx.keys.path) || Object.hasOwn(userMessage, ctx.keys.call));
			if (typeof userMessage !== "string" && !isBindingOrCall) throw new ExpressValidationError(`Event userMessage must be a string, a $path data binding or a function call, got ${describeExpressValue(fnKwargs.userMessage)}.`);
			event.userMessage = userMessage;
		}
		const contextNode = fnArgs.length === 2 ? fnArgs[1] : fnKwargs.context;
		if (contextNode === void 0) return { event };
		const rawContext = compile(contextNode);
		const compiledContext = {};
		const mergeContext = (source) => {
			for (const [k, v] of Object.entries(source)) setOwnEntry(compiledContext, k, v);
		};
		if (rawContext && typeof rawContext === "object") {
			if (Array.isArray(rawContext)) {
				for (const item of rawContext) if (item && typeof item === "object" && !Array.isArray(item)) mergeContext(item);
			} else mergeContext(rawContext);
		}
		event.context = compiledContext;
		return { event };
	}
	_compileValue(val, rawSymbols, compIds, ctx, targetMajorMinor, isAction = false, inlineCtx, allowComponentRef = false, allowListComponentRefs = false, slot) {
		if (Array.isArray(val)) {
			const itemsSlot = itemSlot(slot);
			const itemIsAction = isAction || isActionSlot(itemsSlot?.schema, itemsSlot?.helper);
			const itemPropType = itemsSlot ? resolvePropertyType(itemsSlot.helper, "", itemsSlot.schema) : void 0;
			return val.map((item, index) => this._compileValue(item, rawSymbols, compIds, ctx, targetMajorMinor, itemIsAction, inlineCtx ? {
				...inlineCtx,
				index
			} : void 0, allowListComponentRefs || itemPropType === "Child", itemPropType === "ChildList" && Array.isArray(item), itemsSlot));
		}
		if (isExpressNode(val, "map")) return this.compileMapLiteral(val.entries, rawSymbols, compIds, ctx, targetMajorMinor, isAction, slot);
		if (isExpressNode(val, "path")) return { [ctx.keys.path]: val.path };
		if (isExpressNode(val, "variable")) return this.compileVariableRef(val.name, rawSymbols, compIds, ctx, targetMajorMinor, isAction, allowComponentRef, allowListComponentRefs, slot);
		if (isExpressNode(val, "skipped")) throw new ExpressValidationError("'_' can only stand in for an argument.");
		if (isExpressNode(val, "check")) {
			const { condition } = this.compileCheckCall(val, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
			return condition;
		}
		if (isExpressNode(val, "call")) return this.compileCallValue(val, rawSymbols, compIds, ctx, targetMajorMinor, isAction, inlineCtx);
		return val;
	}
	compileMapLiteral(entries, rawSymbols, compIds, ctx, targetMajorMinor, isAction, slot) {
		const dictRes = {};
		for (const [k, v] of Object.entries(entries)) {
			const entrySlot = propertySlot(slot, k);
			const entryIsAction = isAction || isActionSlot(entrySlot?.schema, entrySlot?.helper);
			const entryPropType = entrySlot ? resolvePropertyType(entrySlot.helper, k, entrySlot.schema) : void 0;
			setOwnEntry(dictRes, k, this._compileValue(v, rawSymbols, compIds, ctx, targetMajorMinor, entryIsAction, void 0, entryPropType === "Child", entryPropType === "ChildList" && Array.isArray(v), entrySlot));
		}
		return dictRes;
	}
	compileVariableRef(refName, rawSymbols, compIds, ctx, targetMajorMinor, isAction, allowComponentRef, allowListComponentRefs, slot) {
		ctx.referencedVars.add(refName);
		if (compIds.has(refName)) return compIds.get(refName);
		if (Object.hasOwn(rawSymbols, refName)) {
			if (ctx.resolving.has(refName)) throw new ExpressValidationError(`Variable '${refName}' refers to itself through its own value.`);
			ctx.resolving.add(refName);
			try {
				return this._compileValue(rawSymbols[refName], rawSymbols, compIds, ctx, targetMajorMinor, isAction, void 0, allowComponentRef, allowListComponentRefs, slot);
			} finally {
				ctx.resolving.delete(refName);
			}
		}
		if (!allowComponentRef) {
			if (ctx.allowPending) throw new PendingVariableError(refName);
			throw new ExpressValidationError(`Variable '${refName}' is not assigned in surface.`);
		}
		return refName;
	}
	compileCallValue(callVal, rawSymbols, compIds, ctx, targetMajorMinor, isAction, inlineCtx) {
		const fnName = callVal.name;
		const fnArgs = callVal.args;
		const fnKwargs = callVal.kwargs;
		if (fnName === "_template") return this.compileTemplateHelper(fnArgs, rawSymbols, compIds, ctx, targetMajorMinor, isAction);
		if (fnName === "Event") return this.compileEventCall(callVal, rawSymbols, compIds, ctx, targetMajorMinor);
		if (this.definesComponent(fnName, fnKwargs.catalogId)) return this.compileInlineComponent(callVal, rawSymbols, compIds, ctx, targetMajorMinor, inlineCtx);
		const [compiledFn] = this.compileFunctionCall(callVal, rawSymbols, compIds, ctx, targetMajorMinor, false, false);
		if (isAction) return { functionCall: compiledFn };
		return compiledFn;
	}
	compileTemplateHelper(fnArgs, rawSymbols, compIds, ctx, targetMajorMinor, isAction) {
		if (fnArgs.length < 2) throw new ExpressParseError("_template helper requires exactly 2 arguments: path and templateComponent.");
		const pathVal = this._compileValue(fnArgs[0], rawSymbols, compIds, ctx, targetMajorMinor, isAction);
		if (!pathVal || typeof pathVal !== "object" || !(ctx.keys.path in pathVal)) throw new ExpressParseError(`The first argument to _template must be a dynamic data binding path (prefixed by $), got: ${formatValue(fnArgs[0])}`);
		const compIdVal = this._compileValue(fnArgs[1], rawSymbols, compIds, ctx, targetMajorMinor, isAction, void 0, true, false);
		return {
			path: pathVal[ctx.keys.path],
			componentId: compIdVal
		};
	}
	compileInlineComponent(callVal, rawSymbols, compIds, ctx, targetMajorMinor, inlineCtx) {
		ctx.inlineCounter += 1;
		const inlineId = inlineCtx ? inlineCtx.index !== void 0 ? `${inlineCtx.parentId}_${inlineCtx.property}_${inlineCtx.index}` : `${inlineCtx.parentId}_${inlineCtx.property}` : `_inline_${ctx.inlineCounter}`;
		const actualId = typeof callVal.kwargs.id === "string" && callVal.kwargs.id ? callVal.kwargs.id : inlineId;
		if (Object.hasOwn(rawSymbols, actualId) || Array.from(compIds.values()).includes(actualId) || ctx.generatedIds.has(actualId)) throw new ExpressIdCollisionError(actualId);
		ctx.generatedIds.add(actualId);
		const extraStartIndex = ctx.extraComponents.length;
		const compiledInline = this._compileAstNode(inlineId, callVal, rawSymbols, compIds, ctx, targetMajorMinor);
		if (compiledInline) {
			ctx.extraComponents.splice(extraStartIndex, 0, compiledInline);
			return compiledInline.id;
		}
		return inlineId;
	}
	_checkDataBindings(compName, topLevelPropName, val, schema, helper, rawSymbols) {
		const walk = (v, s, seen) => {
			if (isExpressNode(v, "path")) {
				if (s && !helper.admitsPath(s)) throw new ExpressForbiddenDatabindingError(compName, topLevelPropName);
				return;
			}
			if (isExpressNode(v, "variable")) {
				if (!seen.has(v.name) && Object.hasOwn(rawSymbols, v.name)) walk(rawSymbols[v.name], s, /* @__PURE__ */ new Set([...seen, v.name]));
				return;
			}
			if (Array.isArray(v)) {
				const itemSchema = s ? helper.resolveItemSchema(s) : void 0;
				for (const item of v) walk(item, itemSchema, seen);
				return;
			}
			if (isExpressNode(v, "map")) for (const [k, subVal] of Object.entries(v.entries)) {
				const propSchema = s ? helper.resolvePropertySchema(s, k) : void 0;
				walk(subVal, propSchema, seen);
			}
		};
		walk(val, schema, /* @__PURE__ */ new Set());
	}
};

// node_modules/@a2ui/agent/src/inference-formats/express/response-stream.js
function createFrozenSet(values) {
	const set = new Set(values);
	const rejectMutation = () => {
		throw new TypeError("DEFAULT_EXPRESS_PROGRESSIVE_KEYS is read-only.");
	};
	Object.defineProperty(set, "add", {
		value: rejectMutation,
		writable: false,
		configurable: false
	});
	Object.defineProperty(set, "delete", {
		value: rejectMutation,
		writable: false,
		configurable: false
	});
	Object.defineProperty(set, "clear", {
		value: rejectMutation,
		writable: false,
		configurable: false
	});
	return Object.freeze(set);
}
const DEFAULT_EXPRESS_PROGRESSIVE_KEYS = createFrozenSet(["text"]);
function compilationErrorClass(error) {
	if (error instanceof ExpressValidationError) return A2uiCompilationValidationError;
	const cause = error.cause;
	if (error instanceof ExpressParseError || cause instanceof ExpressSyntaxError) return A2uiCompilationParseError;
	return A2uiCompilationError;
}
function wrapExpressCompilationError(error, rawContent) {
	if (error instanceof A2uiCompilationError) return error;
	if (error instanceof ExpressCompilerError) {
		const cause = error.cause;
		let line;
		let column;
		if (error instanceof ExpressSyntaxError) {
			line = error.line;
			column = error.column;
		} else if (cause instanceof ExpressSyntaxError) {
			line = cause.line;
			column = cause.column;
		}
		const helpMessage = error.helpMessage || "Please correct the syntax error in your Express DSL.";
		const wrapped = new (compilationErrorClass(error))(formatErrorMessage(error), {
			rawContent,
			line,
			column,
			helpMessage
		});
		wrapped.cause = error;
		return wrapped;
	}
	if (error instanceof A2uiError) return error;
	const reason = error instanceof Error ? error.message : String(error);
	const wrapped = new A2uiCompilationError(`Failed to compile A2UI block: ${reason}`, { rawContent });
	wrapped.cause = error;
	return wrapped;
}

// scripts/vendor/a2ui-express.entry.mjs
const BUILT_FROM = {
  "name": "@a2ui/agent",
  "version": "0.3.0",
  "packages": [
    {
      "name": "@a2ui/agent",
      "version": "0.3.0",
      "license": "Apache-2.0"
    },
    {
      "name": "@a2ui/web_core",
      "version": "0.17.0",
      "license": "Apache-2.0"
    },
    {
      "name": "antlr4ng",
      "version": "3.0.16",
      "license": "BSD-3-Clause"
    }
  ]
};
function copyJson(value) {
	return JSON.parse(JSON.stringify(value));
}
function permittedNames(oneOf, prefix) {
	if (!Array.isArray(oneOf)) return null;
	const names = /* @__PURE__ */ new Set();
	for (const option of oneOf) {
		const ref = option && typeof option === "object" ? option.$ref : void 0;
		if (typeof ref !== "string" || !ref.startsWith(prefix)) continue;
		names.add(ref.slice(prefix.length).replace(/~([01])/g, (_, digit) => digit === "1" ? "/" : "~"));
	}
	return names;
}
function permittedEntries(entries, permitted) {
	const names = /* @__PURE__ */ new Map();
	if (!entries || typeof entries !== "object" || Array.isArray(entries)) return names;
	for (const name of Object.keys(entries)) if (permitted && !permitted.has(name)) delete entries[name];
	else names.set(name, true);
	return names;
}
function catalogFromDocument(document) {
	const source = copyJson(document);
	if (typeof source.catalogId !== "string" || !source.catalogId) throw new A2uiCatalogError("No catalog ID: the catalog document has no catalogId.");
	if (typeof source.protocolVersion !== "string" || !source.protocolVersion) throw new A2uiCatalogError("No protocol version: the catalog document has no protocolVersion.");
	const defs = source.$defs && typeof source.$defs === "object" ? source.$defs : {};
	const components = permittedEntries(source.components, permittedNames(defs.anyComponent?.oneOf, "#/components/"));
	const functions = permittedEntries(source.functions, permittedNames(defs.anyFunction?.oneOf, "#/functions/"));
	for (const union of ["anyComponent", "anyFunction"]) {
		if (!Object.prototype.hasOwnProperty.call(defs, union)) continue;
		const value = defs[union];
		delete defs[union];
		defs[union] = value;
	}
	return {
		id: source.catalogId,
		protocolVersion: toWireProtocolVersion(source.protocolVersion),
		components,
		functions,
		toJson: () => copyJson(source)
	};
}
function createExpressCompiler(catalogDocuments, surfaceId = "main", version) {
	const catalogs = toCatalogList((Array.isArray(catalogDocuments) ? catalogDocuments : [catalogDocuments]).map((document) => catalogFromDocument(document)));
	const resolved = resolveExpressVersion(catalogs, version);
	return { compile(source, isFinal = true) {
		const compiler = new ExpressCompiler(catalogs, resolved);
		try {
			return compiler.compile(source, surfaceId, isFinal);
		} catch (error) {
			throw wrapExpressCompilationError(error, source);
		}
	} };
}

export { BUILT_FROM, catalogFromDocument, createExpressCompiler };
