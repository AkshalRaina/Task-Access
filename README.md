# CSV Viewer (MERN)

Upload a CSV, browse it as a table, and narrow it down with any number of column filters.

- **MongoDB** stores each uploaded file and its rows
- **Express / Node** parses the CSV, works out column types, and runs filters, sorting and paging as Mongo queries
- **React** (Vite) shows the uploads list, filter builder and table

## Run it

```bash
npm install
npm run db        # starts MongoDB in Docker (needs Docker Desktop running)
npm run dev       # API on :5050, web app on http://localhost:5173
```

To use another MongoDB (for example Atlas), copy `server/.env.example` to `server/.env` and set `MONGODB_URI`.

Production: `npm run build && npm start` serves the built app and the API on http://localhost:5050.

Tests: `npm test`

## Features

- Upload by drag-and-drop or the file picker. The delimiter is auto-detected (comma, semicolon, tab or pipe), and the first row can be used as the header or not.
- Uploads are saved and listed in the sidebar, where you can reopen or delete them.
- Each column's type is detected (text, number, date or true/false), and the filter conditions offered depend on that type:
  - text: contains, equals, starts/ends with, any of, regex, and more
  - number: =, ≠, >, ≥, <, ≤, between
  - date: on, before, after, between
  - true/false: is true, is false
  - every type: is empty, is not empty
- Filters can be added, edited, turned off and on, or removed. They combine with **AND** or **OR**, and each filter shows how many rows it matches on its own.
- Click ▾ on a column header to add a filter for that column. Text filters suggest the column's values.
- A search box looks across all columns. Click a column header to sort it (empty cells always sort last). Results are paged.
- **Export filtered CSV** downloads the rows that are currently shown.
