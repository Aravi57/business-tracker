# Business tracker

Income and expense tracker: https://aravi57.github.io/business-tracker/

The page is plain HTML, CSS and JavaScript on GitHub Pages. A small Neon Function reads and writes a Neon Postgres database.

## Access

There is no login. **Anyone who finds the site can see, change and delete the entries.**

## Run

```
npm install
neon link                               # once per computer
neon env pull --file .env -s postgres   # database address
npm run setup          # creates the tables
npm run dev            # http://localhost:8795, real data
npm run dev:sample     # http://localhost:8796, sample data
npm test               # sums, plus the server against an in-memory Postgres
npm run deploy:server  # publishes the server part to Neon; run after changes in server/
```

- Every push to `main` is tested and published by `.github/workflows/deploy.yml`.
- `server/app.js` handles the data; `functions/index.js` runs it on Neon. Tables are in `db/schema.sql`.
- Each order is a bill (`bt_bills`). Its sale and expenses are entries with that `bill_id`; deleting a bill deletes them.
- Labourers (`bt_labourers`) have a fixed salary per bill. Each one ticked on a bill becomes an expense entry with their `labourer_id`.
- Part payments are kept by date in `bt_payments`. An entry's balance is its amount less its payments; `paid` means settled in full.
- Income categories have a GST %. The GST is worked out on the full amount, stored on the entry when saved, and taken off the profit: profit = income - expenses - labour - GST on income.
- Office entries are entries without a bill. Categories of kind `office` are for them and for products; `bt_check_category` keeps the other kinds apart.
- `addPurchase` saves an office expense and the stock it bought in one statement. The stock points to the entry (`entry_id`).
- Stock (`bt_products`, `bt_stock_moves`) counts quantity only and never changes money. The `unit` column is no longer used. The database refuses to go below zero.
- Settings > Backup downloads every table as one JSON file. Restore replaces everything in one step (`bt_restore`), so add new columns and tables there and in `TABLES`.
- Advances to labourers (`bt_advances`) are loans: they never count as an expense or change the profit.
- Profit counts every entry by date, settled or not. The financial year runs April to March.
