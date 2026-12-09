import {useId} from "react";
import {grades} from "./domain";
import {uiText} from "./i18n";
import {Field} from "./ui";

export function requireEnrollment({signup_role, grade_levels, student_name}) {
  if (signup_role !== "parent") {
    throw new Error("Registration is open to parents and guardians.");
  }
  if (grade_levels?.length !== 1 || !grades.includes(grade_levels[0])) {
    throw new Error("Choose a grade from 1 to 6.");
  }
  if (typeof student_name !== "string" || !student_name.trim() || student_name.length > 40) {
    throw new Error("Enter your child’s name (up to 40 characters).");
  }
}

export function readEnrollment(form) {
  const enrollment = {
    signup_role: "parent",
    grade_levels: [Number(form.get("grade"))],
    student_name: String(form.get("student_name") ?? "").trim().replace(/\s+/gu, " "),
  };
  requireEnrollment(enrollment);
  return enrollment;
}

export function EnrollmentFields({busy, defaultGrade}) {
  const studentNameHint = useId();

  return <fieldset className="enrollment-fields" disabled={busy}>
    <legend>{uiText("Child’s learning profile")}</legend>
    <div className="enrollment-grid">
      <div className="enrollment-student-name">
        <Field label="Child’s name" name="student_name" maxLength={40} required
          autoComplete="off" aria-describedby={studentNameHint}/>
        <small id={studentNameHint}>{uiText("A first name or nickname is enough.")}</small>
      </div>
      <Field label="Your child's grade">
        <select name="grade" defaultValue={grades.includes(defaultGrade) ? defaultGrade : ""} required>
          <option value="">{uiText("Select a grade")}</option>
          {grades.map(grade => <option key={grade} value={grade}>{uiText("Grade {0}", [grade])}</option>)}
        </select>
      </Field>
    </div>
    <small>{uiText("Your child’s grade sets the difficulty of their home missions.")}</small>
  </fieldset>;
}
