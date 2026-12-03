---
name: add-constraint
description: >-
  Workflow and CP-SAT modeling rules for adding or modifying an ISchedulingConstraint
  in NurseScheduler. Use when creating a new scheduling rule, modifying CP-SAT
  constraints, or diagnosing schedule infeasibility.
---

# Adding or Modifying a Scheduling Constraint

Follow this workflow when implementing or updating scheduling rules in `NurseScheduler.Core`.

## 1. Shift Variable & Domain Context

- **Shift Dictionary (`shifts`):** Keyed by `(int nurseId, int day, int shift)` mapping to boolean `IntVar`.
- **Shift Indices:** `0 = Morning`, `1 = Evening`, `2 = Night` (`ScheduleResult.HoursPerShift = 8`).
- **Base Hard Limits:** `OrToolsAdapter.BuildVariables` already enforces at most 1 shift per nurse per day and weekly hours `<= constraints.MaxHoursPerWeek`.

## 2. Implementation Steps

1. **Expose Configuration:** Add tunable rule parameters with sensible defaults to `NurseScheduler.Core/Models/HospitalConstraints.cs` rather than hardcoding thresholds inside constraints.
2. **Implement Dual-Purpose Rule (`ISchedulingConstraint` + `IScheduleRuleValidator`):** Create or edit a class in `NurseScheduler.Core/Constraints/` implementing **both** `NurseScheduler.Core/Interfaces/ISchedulingConstraint.cs` and `NurseScheduler.Core/Interfaces/IScheduleRuleValidator.cs`, sharing constants and helper math between solver modeling and pure-C# validation:
   - `Name` — human-readable constraint name used in infeasibility diagnosis and validation violations.
   - `Apply(CpModel model, Dictionary<(int, int, int), IntVar> shifts, List<Nurse> nurses, HospitalConstraints constraints)`
   - `Validate(ScheduleSnapshot snapshot)` — pure-C# evaluation returning `ConstraintViolation` records (`Hard`/`Soft`, exact `Scope`, `AffectedCells`, deduplication) guaranteed 1:1 equivalent to `Apply(...)`. Never leak `Google.OrTools.*` types into `IScheduleRuleValidator`, `ScheduleValidator`, or domain models.
   - `Diagnose(List<Nurse> nurses, HospitalConstraints constraints)` — return clear, human-readable explanations when roster capacity cannot satisfy the rule.
3. **Register in DI:** Register `builder.Services.AddSchedulingConstraint<YourConstraint>();` in `NurseScheduler.Web/Program.cs` **above** `AddScoped<OrToolsAdapter>()` so the rule is registered once as both `ISchedulingConstraint` and `IScheduleRuleValidator`.
4. **Add Tests:**
   - Add solver tests in `NurseScheduler.Tests/OrToolsAdapterTests.cs` covering both feasible schedules and infeasible/edge-case scenarios (including `FailureReasons`).
   - Add pure-C# validation tests in `NurseScheduler.Tests/Core/ScheduleValidatorTests.cs` covering violation `RuleId`, `Severity`, `Scope`, `AffectedCells`, and deduplication.
   - Add bidirectional CP-SAT parity tests in `NurseScheduler.Tests/Solvers/ValidationCpSatParityTests.cs` (curated edge cases + isolated mutation parity) and keep `NurseScheduler.Tests/Architecture/BoundaryAndDiParityTests.cs` green (1:1 DI parity & zero solver leaks).

## 3. CP-SAT Modeling Guardrails

- **Implied Aggregate Linear Bounds:** When adding per-shift or per-window boolean bounds (e.g., `Sum(vars) >= 1` or sliding-window rest caps), also add an implied aggregate linear constraint across the schedule horizon if total capacity can be exceeded. Without this, CP-SAT presolve may convert unit-RHS inequalities into pure SAT clauses (`bool_or`) and stall on infeasible pigeonhole instances (see `SeniorStaffCoverageConstraint` and `MinHoursBetweenShiftsConstraint`).
- **Single Objective Coordination:** `CpModel` supports only one objective call (`Maximize`/`Minimize`). `NursePreferenceConstraint` currently owns `model.Maximize(...)`. Combine any new soft-constraint objective terms into that single call rather than issuing a second `Maximize`/`Minimize`, and update `ScheduleResult.CalculateSummaryMetrics(nurses)` if new summary metrics are needed.

## 4. Verification

Run from the repository root:

```bash
dotnet build
dotnet test
```
