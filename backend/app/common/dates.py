"""從外面收進來的日期：年份離譜的先回 422，後面換算時區、加減天數才不會超出範圍。

範圍刻意放寬，只擋明顯不可能的值。"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from pydantic import AfterValidator

MIN_YEAR = 1900
MAX_YEAR = 2200


def _reasonable(value: date) -> date:
    if not MIN_YEAR <= value.year <= MAX_YEAR:
        raise ValueError(f"日期要在西元 {MIN_YEAR} 到 {MAX_YEAR} 年之間")
    return value


InputDate = Annotated[date, AfterValidator(_reasonable)]
