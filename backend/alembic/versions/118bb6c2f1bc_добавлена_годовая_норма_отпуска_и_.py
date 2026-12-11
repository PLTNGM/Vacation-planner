"""добавлена годовая норма отпуска и таблица операций баланса

Revision ID: 118bb6c2f1bc
Revises: e50e68a31894
Create Date: 2026-12-11 13:12:08.566838

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "118bb6c2f1bc"
down_revision: str | Sequence[str] | None = "e50e68a31894"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "vacation_balance_entries",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column(
            "entry_type",
            sa.Enum(
                "annual_accrual",
                "manual_adjustment",
                "vacation_deduction",
                "vacation_refund",
                name="balance_entry_type",
                native_enum=False,
                length=30,
            ),
            nullable=False,
        ),
        sa.Column("days_delta", sa.Integer(), nullable=False),
        sa.Column("accrual_year", sa.SmallInteger(), nullable=True),
        sa.Column("comment", sa.String(length=500), nullable=True),
        sa.Column("created_by_employee_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(entry_type = 'annual_accrual' AND accrual_year BETWEEN 1900 AND 2100) "
            "OR (entry_type <> 'annual_accrual' AND accrual_year IS NULL)",
            name="ck_vacation_balance_entries_accrual_year_consistency",
        ),
        sa.CheckConstraint(
            "(entry_type = 'annual_accrual' AND days_delta >= 0) "
            "OR (entry_type = 'manual_adjustment' AND days_delta <> 0) "
            "OR (entry_type = 'vacation_deduction' AND days_delta < 0) "
            "OR (entry_type = 'vacation_refund' AND days_delta > 0)",
            name="ck_vacation_balance_entries_days_delta_by_type",
        ),
        sa.CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_vacation_balance_entries_comment_non_empty"),
        sa.ForeignKeyConstraint(["created_by_employee_id"], ["employees.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_vacation_balance_entries_created_by_employee_id",
        "vacation_balance_entries",
        ["created_by_employee_id"],
        unique=False,
    )
    op.create_index(
        "ix_vacation_balance_entries_employee_created_id",
        "vacation_balance_entries",
        ["employee_id", "created_at", "id"],
        unique=False,
    )
    op.create_index(
        "uq_vacation_balance_entries_employee_accrual_year",
        "vacation_balance_entries",
        ["employee_id", "accrual_year"],
        unique=True,
        postgresql_where=sa.text("entry_type = 'annual_accrual'"),
    )
    op.add_column("employees", sa.Column("annual_vacation_days", sa.Integer(), server_default=sa.text("28"), nullable=False))
    op.create_check_constraint(
        "ck_employees_annual_vacation_days_range",
        "employees",
        "annual_vacation_days BETWEEN 0 AND 366",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("ck_employees_annual_vacation_days_range", "employees", type_="check")
    op.drop_column("employees", "annual_vacation_days")
    op.drop_index(
        "uq_vacation_balance_entries_employee_accrual_year",
        table_name="vacation_balance_entries",
        postgresql_where=sa.text("entry_type = 'annual_accrual'"),
    )
    op.drop_index("ix_vacation_balance_entries_employee_created_id", table_name="vacation_balance_entries")
    op.drop_index("ix_vacation_balance_entries_created_by_employee_id", table_name="vacation_balance_entries")
    op.drop_table("vacation_balance_entries")
