import { useState } from "react";
import { useApi } from "../../lib/useApi";
import { EmptyState, PageError, Spinner } from "../../components/ui";

interface TableInfo {
  name: string;
  rows: number;
}

interface ColumnInfo {
  name: string;
  type: string;
}

interface TableDetail {
  table: string;
  limit: number;
  columns: ColumnInfo[];
  rows: Record<string, string | number | null>[];
}

// A plain view of the real database. The admin picks a table and reads its
// rows. Nothing here changes data.
export function StaffDatabase() {
  const { data, error, loading, reload } = useApi<{ tables: TableInfo[] }>("/database/tables");
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useApi<TableDetail>(selected ? `/database/tables/${selected}` : null);

  if (loading && !data) return <Spinner label="Loading tables" />;
  if (error) return <PageError message={error} onRetry={reload} />;

  const tables = data?.tables ?? [];
  const rows = detail.data?.rows ?? [];
  const columns = detail.data?.columns ?? [];

  return (
    <div className="page-stack">
      <section className="card" style={{ padding: "20px" }}>
        <div className="card-head">
          <div>
            <h2>Database tables</h2>
            <p>
              Pick a table to read its rows. The count is the number of records in each table.
            </p>
          </div>
        </div>

        {tables.length === 0 ? (
          <EmptyState
            icon="file"
            title="No tables yet"
            message="Start the database first, then reload this page."
          />
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "12px" }}>
            {tables.map((table) => (
              <button
                key={table.name}
                type="button"
                className={`btn btn-sm ${selected === table.name ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setSelected(table.name)}
              >
                {table.name}
                <span style={{ marginLeft: "6px", opacity: 0.7 }}>{table.rows}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {selected ? (
        <section className="card" style={{ padding: "20px" }}>
          <div className="card-head">
            <div>
              <h2>{selected}</h2>
              <p>
                {detail.data ? `${rows.length} row(s) shown, up to ${detail.data.limit}` : "Loading rows"}
                {" · "}
                {columns.length} column(s)
              </p>
            </div>
          </div>

          {detail.loading && !detail.data ? <Spinner label="Loading rows" /> : null}
          {detail.error ? (
            <PageError message={detail.error} onRetry={detail.reload} />
          ) : null}

          {detail.data && rows.length === 0 ? (
            <EmptyState
              icon="file"
              title="This table is empty"
              message="No records yet. The app fills this table when you use it."
            />
          ) : null}

          {detail.data && rows.length > 0 ? (
            <div style={{ overflowX: "auto", marginTop: "12px" }}>
              <table className="data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th
                        key={column.name}
                        style={{ textAlign: "left", padding: "8px 10px", whiteSpace: "nowrap" }}
                        title={column.type}
                      >
                        {column.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={index}>
                      {columns.map((column) => (
                        <td
                          key={column.name}
                          style={{
                            padding: "8px 10px",
                            borderTop: "1px solid rgba(127,127,127,0.25)",
                            verticalAlign: "top",
                            maxWidth: "320px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {row[column.name] === null || row[column.name] === undefined ? (
                            <span style={{ opacity: 0.5 }}>null</span>
                          ) : (
                            String(row[column.name])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
