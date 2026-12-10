import { describe, expect, it } from "vitest";
import stepperSource from "../client/components/time-picker/StepperTime.tsx?raw";
import partsSource from "../client/components/time-picker/parts.tsx?raw";
import pickerSource from "../client/components/DateTimeInput.tsx?raw";
import en from "../client/locales/en.json";
import ko from "../client/locales/ko.json";

// The time-picker files import React Native, which Node cannot load; they are read as source.
describe("stepper time picker", () => {
  it("draws - and + as bordered 44 pt circles and has a keyboard button", () => {
    expect(stepperSource).toMatch(/<TimeIconButton bordered icon="Minus"/);
    expect(stepperSource).toMatch(/<TimeIconButton bordered icon="Plus"/);
    expect(partsSource).toMatch(/borderWidth: bordered \? 1 : 0/);
    expect(partsSource).toMatch(/borderColor: theme\.colors\.border/);
    expect(partsSource).toMatch(/width: MIN_TOUCH,\s*height: MIN_TOUCH/);
    expect(stepperSource).toMatch(/icon="Keyboard" label=\{t\("picker\.typeTime"\)\}/);
  });

  it("reuses the shared typed fields and finishes with the picker's submit", () => {
    expect(stepperSource).toMatch(/<TypedTimeFields time=\{time\} onChange=\{onChange\} onSubmit=\{onSubmit\}/);
    expect(stepperSource).not.toMatch(/TextInput/);
  });

  it("does not depend on the wheels", () => {
    const siblings = [...stepperSource.matchAll(/from "(\.\/[^"]+)"/g)].map((match) => match[1]);
    expect(siblings).toEqual(["./parts", "./time-logic"]);
    expect(partsSource).not.toMatch(/from "\.\/WheelTime"/);
  });

  it("is what the picker draws for the default style, and the wheels for the other", () => {
    expect(pickerSource).toMatch(/steppers: StepperTime,/);
    expect(pickerSource).toMatch(/wheels: WheelTime,/);
    expect(pickerSource).not.toMatch(/GridTime|ListTime|TRIAL/);
    expect(pickerSource).not.toMatch(/function Stepper\b/);
  });

  it("words the way back in English and Korean", () => {
    expect(en.picker.showSteppers).toBeTruthy();
    expect(ko.picker.showSteppers).toBeTruthy();
    for (const key of ["hour", "minute", "typeTime", "decrease", "increase"] as const) {
      expect(en.picker[key]).toBeTruthy();
      expect(ko.picker[key]).toBeTruthy();
    }
  });
});
