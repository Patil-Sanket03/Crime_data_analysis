import dotenv from "dotenv";
import { createReadStream } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { parse } from "csv-parse";
import { MongoClient } from "mongodb";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
dotenv.config({ path: join(ROOT, "backend", ".env") });
const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("MONGODB_URI is not set!");
  process.exit(1);
}

function stripKeys(row) {
  const o = {};
  for (const [k, v] of Object.entries(row)) {
    o[k.trim()] = v;
  }
  return o;
}

function extractYear(value) {
  if (value == null || value === "") return undefined;
  const s = String(value);
  const m = s.match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : undefined;
}

async function seed() {
  console.log("Connecting to MongoDB Atlas...");
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const db = client.db();
  console.log("Connected to database:", db.databaseName);

  const indiaCol = db.collection("india_crimes");
  await indiaCol.deleteMany({});
  console.log("Cleared existing india_crimes collection.");

  const csvPath = join(ROOT, "data", "crime_dataset_india (1).csv");
  const parser = createReadStream(csvPath).pipe(
    parse({
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      bom: true,
    })
  );

  const indiaDocs = [];
  const yearCounts = { "2020": 0, "2021": 0, "2022": 0, "2023": 0, "2024": 0 };
  const PER_YEAR_LIMIT = 1500;

  for await (const record of parser) {
    const doc = stripKeys(record);
    if (!doc.Region || !doc.Crime_Type) continue; // skip rows without region or crime type
    const y = extractYear(doc.Date ?? doc["Date"]);
    if (y && yearCounts[y] !== undefined) {
      if (yearCounts[y] >= PER_YEAR_LIMIT) continue;
      yearCounts[y]++;
    }
    if (y) doc.Year = y;
    indiaDocs.push(doc);
    if (Object.values(yearCounts).every((c) => c >= PER_YEAR_LIMIT)) break;
  }

  if (indiaDocs.length > 0) {
    // Insert in batches of 2000
    for (let i = 0; i < indiaDocs.length; i += 2000) {
      await indiaCol.insertMany(indiaDocs.slice(i, i + 2000));
    }
    console.log(`Inserted ${indiaDocs.length} records into india_crimes across years:`, yearCounts);
  }

  const globalCol = db.collection("global_crimes");
  await globalCol.deleteMany({});
  console.log("Cleared existing global_crimes collection.");

  const globalSample = [
    { Country: "United States", City: "New York", Crime_Type: "Theft", Year: "2023", Rate: 1850.5 },
    { Country: "United States", City: "Los Angeles", Crime_Type: "Burglary", Year: "2023", Rate: 1420.2 },
    { Country: "United Kingdom", City: "London", Crime_Type: "Robbery", Year: "2023", Rate: 980.4 },
    { Country: "Canada", City: "Toronto", Crime_Type: "Auto Theft", Year: "2023", Rate: 650.1 },
    { Country: "Australia", City: "Sydney", Crime_Type: "Assault", Year: "2023", Rate: 720.8 },
    { Country: "Germany", City: "Berlin", Crime_Type: "Theft", Year: "2023", Rate: 1100.3 },
    { Country: "Japan", City: "Tokyo", Crime_Type: "Fraud", Year: "2023", Rate: 210.0 },
    { Country: "France", City: "Paris", Crime_Type: "Pickpocketing", Year: "2023", Rate: 1640.7 },
  ];

  await globalCol.insertMany(globalSample);
  console.log(`Inserted ${globalSample.length} dummy records into global_crimes.`);

  await client.close();
  console.log("Atlas setup and dummy data seeding completed successfully!");
}

seed().catch((err) => {
  console.error("Error seeding dummy data:", err);
  process.exit(1);
});
