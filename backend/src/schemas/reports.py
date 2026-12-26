from enum import StrEnum


class ReportTemplate(StrEnum):
    """Код шаблона выгрузки графика отпусков в Excel."""

    ZUP_3_1 = "1c-zup-3.1"
    T_7 = "t-7"
