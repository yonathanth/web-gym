import { describe, expect, it } from "vitest";
import { ethiopianToIso, guessColumns, readAmount, readDate, readInvoiceText, readPhone } from "../src/index.js";

describe("reading old spreadsheets", () => {
  it("converts Ethiopian dates", () => {
    expect(ethiopianToIso(2019, 4, 22)).toBe("2026-12-31");
    expect(ethiopianToIso(2000, 1, 1)).toBe("2007-09-12");
    expect(ethiopianToIso(2015, 13, 6)).toBe("2023-09-11");
    expect(ethiopianToIso(2016, 1, 1)).toBe("2023-09-12");
    expect(ethiopianToIso(2016, 13, 5)).toBe("2024-09-10");
    expect(ethiopianToIso(2016, 13, 6)).toBeNull();
  });

  it("reads dates in the chosen order and refuses impossible ones", () => {
    expect(readDate("03/04/2026", "dmy")).toBe("2026-04-03");
    expect(readDate("03/04/2026", "mdy")).toBe("2026-03-04");
    expect(readDate("22/04/2019", "ethiopian")).toBe("2026-12-31");
    expect(readDate("2025-07-08T00:00:00.000Z", "ethiopian")).toBe("2025-07-08");
    expect(readDate("31/02/2026", "dmy")).toBeNull();
    expect(readDate("soon", "dmy")).toBeNull();
  });

  it("repairs phone numbers", () => {
    expect(readPhone("911223344")).toBe("0911223344");
    expect(readPhone("+251 91 122 3344")).toBe("0911223344");
    expect(readPhone("0911-22-33-44")).toBe("0911223344");
    expect(readPhone("12345")).toBeNull();
  });

  it("reads amounts", () => {
    expect(readAmount("1,500.50 ETB")).toBe(150_050);
    expect(readAmount("2000 birr")).toBe(200_000);
    expect(readAmount("free")).toBeNull();
  });

  it("matches headings to fields", () => {
    expect(guessColumns(["Name", " Phone Number", "Service Name", "Start Date"])).toEqual({ fullName: 0, phone: 1, service: 2, startDate: 3 });
    expect(guessColumns(["No", "Full Name", "Registration Date", "Receipt No", "Receipt Date", "Amount Paid", "Expiry"])).toEqual({ fullName: 1, registeredOn: 2, invoiceNumber: 3, invoiceDate: 4, amount: 5, endDate: 6 });
  });
});

describe("reading a SantimPay invoice", () => {
  const irn = "ab12".repeat(16);

  it("takes the numbers from a copied receipt page", () => {
    expect(readInvoiceText(`የደረሰኝ ቁጥር (Doc.No):\n27\nTaxable Total:\n10.00\nጠቅላላ ዋጋ (Total):\n1,150.00\nIRN: ${irn}\n`)).toEqual({ invoiceNumber: "27", irn, qr: null, total: 115_000 });
    expect(readInvoiceText(`Document No: 27\nIRN: ${irn}\nTotal Price including Tax 11.50`)).toMatchObject({ invoiceNumber: "27", total: 1_150 });
  });

  it("recognises the tax authority QR code only", () => {
    expect(readInvoiceText("https://eirmsportal.mor.gov.et/public/invoice?t=abc").qr).toBe("https://eirmsportal.mor.gov.et/public/invoice?t=abc");
    expect(readInvoiceText("https://eirmsportal.mor.gov.et.example.com/x").qr).toBeNull();
  });
});
