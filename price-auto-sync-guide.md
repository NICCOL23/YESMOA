# 예스모아 매입 단가 자동 갱신

2026-12-25에 예스모아 Supabase 프로젝트에 적용했습니다.

- 정상 매입 단가의 CPU·RAM·SSD·HDD 기준 품목 732개를 월드메모리 단가표와 대조합니다.
- 현재 725개는 정확히 대응합니다. 서버 DDR4 메모리 7개는 원본에서 속도별로 나뉘어 있어 자동 변경 대상에서 제외했습니다.
- 최초 실행에서 303개 단가를 실제로 변경했고 `yesmoa_price_history`에 출처를 기록했습니다.
- Supabase Edge Function `worldmemory-price-sync`가 웹 가격표를 읽고, `yesmoa_prices_auto_sync` RPC로 한 번에 저장합니다.
- Supabase Cron 작업 `yesmoa-worldmemory-hourly`가 매시 7분(UTC)에 실행합니다. 한국시간으로도 매시 7분입니다.
- 인증용 토큰은 Supabase Vault `yesmoa_worldmemory_cron_token`에 보관하며 저장소에 포함하지 않습니다.
- 가격 급등락, 품목명 대조 실패, 네트워크 장애, 데이터베이스 버전 충돌 시 해당 회차의 변경을 중단합니다.

## 확인

```sql
select jobid, jobname, schedule, active
from cron.job where jobname = 'yesmoa-worldmemory-hourly';

select count(*), max(changed_at)
from public.yesmoa_price_history where source = 'worldmemory';

select id, status_code, content, error_msg
from net._http_response
order by created desc limit 10;
```

`price-auto-sync.sql`은 적용된 데이터베이스 함수와 이력 컬럼의 기록용 SQL입니다. `price-auto-sync-schedule.sql`은 예약 설정을 다시 만들 때 쓰며, 이미 활성화된 예약에 중복 실행하지 마세요. Edge Function의 실행 코드는 Supabase 프로젝트에서 관리합니다. GitHub Actions로 다시 예약하면 중복 갱신되므로 사용하지 않습니다.
