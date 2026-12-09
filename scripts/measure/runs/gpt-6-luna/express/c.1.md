```text
surface("dependency_upgrades")
$/dependencies = [{name: "React 19", rollout: [], note: ""}, {name: "Node 22", rollout: [], note: ""}, {name: "ESLint 9", rollout: [], note: ""}]
$/regression = []
$/window = []
root = Column([List(_template($/dependencies, item)), regression, window, send])
item = Column([Text($name), ChoicePicker("Rollout decision for this dependency", "mutuallyExclusive", [{label: "Upgrade now", value: "upgrade_now"}, {label: "Defer", value: "defer"}, {label: "Skip", value: "skip"}], $rollout), TextField("Note for this dependency", $note)])
regression = ChoicePicker("Run the full regression suite before merging?", "mutuallyExclusive", [{label: "Yes", value: "yes"}, {label: "No", value: "no"}], $/regression)
window = ChoicePicker("Rollout window", "mutuallyExclusive", [{label: "Weekday", value: "weekday"}, {label: "Weekend", value: "weekend"}], $/window)
send = Button(Text("Submit"), "primary", Event("submit", {dependencies: $/dependencies, regression: $/regression, window: $/window}, userMessage="Choose rollout decisions and notes for each dependency, whether to run the full regression suite, and a rollout window"), ?required($/window, "Choose a rollout window"))
```
