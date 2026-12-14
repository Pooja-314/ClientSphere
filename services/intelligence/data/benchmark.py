import time
from app.schemas.contracts import CsvImportRequest
from app.services.lead_processor import process_lead_csv


def run_benchmark(num_rows: int = 1000):
    lines = ["first_name,last_name,email,phone,company_name,job_title,source,estimated_value"]
    for i in range(num_rows):
        lines.append(
            f"Lead{i},Synthetic,lead{i}@enterprise{i % 50}.io,+1-415-555-{1000 + i:04d},Enterprise {i % 50},VP of Sales,demo_request,{50000 + (i % 10) * 10000}"
        )
    csv_text = "\n".join(lines)
    start = time.perf_counter()
    res = process_lead_csv(
        CsvImportRequest(
            organization_id="bench-org",
            file_name="benchmark.csv",
            csv_text=csv_text,
            idempotency_key=f"bench-{num_rows}-{time.time()}",
        )
    )
    elapsed_ms = (time.perf_counter() - start) * 1000
    print(f"Processed {res.total_rows} rows (valid={res.valid_rows}, dup={res.duplicate_rows}, err={res.error_rows}) in {elapsed_ms:.2f} ms ({res.total_rows / (elapsed_ms / 1000):.0f} rows/sec)")


if __name__ == "__main__":
    run_benchmark(1000)
