from typing import Any, Literal

from pydantic import BaseModel

ComplianceRuleCode = Literal[
    "tk_125_min_14_days",
    "annual_quota_distribution",
    "non_working_days_only",
    "unverified_calendar_years",
    "max_vacation_periods",
]
ComplianceCheckStatus = Literal["ok", "violation", "not_applicable"]
ComplianceCheckSeverity = Literal["info", "warning"]


class ComplianceCheckResponse(BaseModel):
    """Результат одной диагностической проверки правил ТК РФ и ЛНД."""

    code: ComplianceRuleCode
    status: ComplianceCheckStatus
    severity: ComplianceCheckSeverity
    message: str
    details: dict[str, Any]


class EmployeeComplianceResponse(BaseModel):
    """Сводка диагностического аудита правил ТК РФ и ЛНД по отпускам сотрудника за год."""

    employee_id: int
    full_name: str
    is_active: bool
    year: int
    annual_vacation_days: int
    planned_vacation_days_in_year: int
    has_violations: bool
    checks: list[ComplianceCheckResponse]
