import { File, Paths } from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

/** Offers a file to the phone's other apps, such as Files or WhatsApp. */
export async function shareFile({ name, data }: { name: string; data: string }) {
  const file = new File(Paths.cache, name.replace(/[/\\:]/g, "-").slice(-120) || "file");
  if (file.exists) file.delete();
  file.create();
  file.write(data, { encoding: "base64" });
  await Sharing.shareAsync(file.uri);
}

/** Opens the phone's print screen, where a page can also be saved as a PDF. */
export async function print({ html }: { html: string }) {
  // Closing the print screen counts as an error on an iPhone.
  await Print.printAsync({ html }).catch(() => {});
}
