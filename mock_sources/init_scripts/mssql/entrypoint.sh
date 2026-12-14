#!/bin/bash
# Entrypoint for MS SQL Server with automated DB & Table Initialization

# Start SQL Server in background
/opt/mssql/bin/sqlservr &
pid=$!

echo "Waiting for MS SQL Server to start..."
for _attempt in {1..50}; do
    # Try sqlcmd tools18 or standard sqlcmd
    if [[ -x /opt/mssql-tools18/bin/sqlcmd ]]; then
        SQLCMD=(/opt/mssql-tools18/bin/sqlcmd -C)
    elif [[ -x /opt/mssql-tools/bin/sqlcmd ]]; then
        SQLCMD=(/opt/mssql-tools/bin/sqlcmd)
    else
        SQLCMD=(sqlcmd)
    fi

    if "${SQLCMD[@]}" -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "SELECT 1" > /dev/null 2>&1; then
        echo "MS SQL Server is ready. Executing initialization scripts..."
        for script in /docker-entrypoint-initdb.d/*.sql; do
            echo "Executing $script..."
            if ! "${SQLCMD[@]}" -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -b -i "$script"; then
                echo "MS SQL Server initialization failed while executing $script."
                kill "$pid"
                wait "$pid"
                exit 1
            fi
        done
        echo "MS SQL Server initialization completed successfully."
        break
    fi
    sleep 2
done

wait $pid
