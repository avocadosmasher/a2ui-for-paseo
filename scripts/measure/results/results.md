# Prompt format measurement

Collected 2026-12-08 through short-lived Paseo agents (label a2ui-review/enabled=false, so neither the installed tool nor its system prompt hint was attached): claude/claude-haiku-5-5 (thinking "off"; the provider still reported reasoning tokens on some turns), claude/claude-sonnet-5-5 (thinking "low"), codex/gpt-6-luna (reasoning "low"). One session per model and format, turns a, b, c in order; the agents were told to print the tool input and call no tools. The sessions carried the usual coding-agent system prompt and project instructions of their harness. The prompts were the committed texts except for one clause added afterwards to the update sentence of both descriptions ("for only the paths that changed"), and the retry message for gpt-6-luna express b.1 named the path "/express (compiled message)/0" where the tool now says "/express". Seconds run from the prompt entering the session to the end of the reply; reply and thinking tokens are the provider's own counts.

## Prompt sizes (current text)

| Text | chars | approx tokens |
| --- | ---: | ---: |
| tool description (json) | 3901 | 1304 |
| system prompt hint (json) | 387 | 88 |
| tool description (express) | 3479 | 984 |
| system prompt hint (express) | 389 | 88 |

## Generations

| model | format | turn | valid 1st try | valid in the end | retries | error category (1st) | task ok | in place | guidelines | payload chars | approx tokens | reply tokens | thinking tokens | seconds |
| --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| gpt-6-luna | json | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1636 | 734 | 413 | 0 | 8.2 |
| gpt-6-luna | json | b | yes | yes | 0 | ok | yes | yes | +userMessage +context +itemHeadings +optionIds | 431 | 198 | 120 | 0 | 6.1 |
| gpt-6-luna | json | c | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 2165 | 928 | 523 | 0 | 11.6 |
| gpt-6-luna | express | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 968 | 362 | 255 | 0 | 5.5 |
| gpt-6-luna | express | b | no | yes | 1 | validation | yes | yes | +userMessage +context +itemHeadings +optionIds | 401 | 161 | 111 | 0 | 4.7 |
| gpt-6-luna | express | c | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1286 | 465 | 330 | 99 | 9.6 |
| haiku-5.5 | json | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1568 | 715 | 752 | 0 | 4.3 |
| haiku-5.5 | json | b | yes | yes | 0 | ok | yes | yes | +userMessage +context +itemHeadings +optionIds | 420 | 196 | 233 | 415 | 4.4 |
| haiku-5.5 | json | c | no | yes | 1 | validation | yes |  | +userMessage +context +itemHeadings +optionIds | 2204 | 947 | 1109 | 49 | 5.1 |
| haiku-5.5 | express | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 921 | 354 | 332 | 1173 | 7.6 |
| haiku-5.5 | express | b | yes | yes | 0 | ok | yes | yes | +userMessage +context +itemHeadings +optionIds | 398 | 161 | 146 | 239 | 3.6 |
| haiku-5.5 | express | c | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1281 | 476 | 512 | 1952 | 11.3 |
| sonnet-5.5 | json | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1985 | 905 | 805 | 0 | 5.8 |
| sonnet-5.5 | json | b | yes | yes | 0 | ok | yes | yes | +userMessage +context +itemHeadings +optionIds | 394 | 173 | 178 | 106 | 3.4 |
| sonnet-5.5 | json | c | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 2654 | 1200 | 1143 | 109 | 8.5 |
| sonnet-5.5 | express | a | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1165 | 429 | 414 | 0 | 3.7 |
| sonnet-5.5 | express | b | yes | yes | 0 | ok | yes | yes | +userMessage +context +itemHeadings +optionIds | 398 | 161 | 146 | 0 | 2.2 |
| sonnet-5.5 | express | c | yes | yes | 0 | ok | yes |  | +userMessage +context +itemHeadings +optionIds | 1414 | 526 | 550 | 209 | 6.3 |

## Per format

| format | generations | valid 1st try | valid in the end | total retries | task ok | median payload chars | median approx tokens | median reply tokens | median seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| json | 9 | 8 | 9 | 1 | 9 | 1636 | 734 | 523 | 5.8 |
| express | 9 | 8 | 9 | 1 | 9 | 968 | 362 | 330 | 5.5 |

## Per format and turn (median over models, final valid attempt)

| turn | json chars | express chars | json reply tokens | express reply tokens | json seconds | express seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| a | 1636 | 968 | 752 | 332 | 5.8 | 5.5 |
| b | 420 | 398 | 178 | 146 | 4.4 | 3.6 |
| c | 2204 | 1286 | 1109 | 512 | 8.5 | 9.6 |

## Comprehension of the submit prompt

| model | score | wrong |
| --- | --- | --- |
| gpt-6-luna | 6/6 |  |
| haiku-5.5 | 6/6 |  |
| sonnet-5.5 | 6/6 |  |

## Rejected attempts

- gpt-6-luna express b.1 (validation): - /express: surface "release_features" already exists; delete it first or use updateComponents/updateDataModel | To change a form that is already shown, write surface("<its id>") followed only by the changed components and $/path = value lines, without root (or surface("<id>", update=true) when root changes too).
- haiku-5.5 json c.1 (validation): - /messages/0/createSurface/components/8: unknown property "checks"
