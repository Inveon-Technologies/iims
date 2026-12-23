/** The states and territories of India by the first two digits of their GST numbers. */
export const states: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana",
  "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland",
  "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand",
  "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};

type Taxed = { gstRate: number | null; taxablePaise: number | null; cgstPaise: number | null; sgstPaise: number | null; igstPaise: number | null };

/** The lines that a tax invoice has to show, or none when no GST was charged. */
export function taxLines({ gstRate, taxablePaise, cgstPaise, sgstPaise, igstPaise }: Taxed): [string, number][] {
  if (gstRate === null || taxablePaise === null) return [];
  const before: [string, number] = ["Value before tax", taxablePaise];
  return igstPaise ? [before, [`IGST ${gstRate}%`, igstPaise]] : [before, [`CGST ${gstRate / 2}%`, cgstPaise!], [`SGST ${gstRate / 2}%`, sgstPaise!]];
}
