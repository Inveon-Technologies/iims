/** Stands in for Razorpay: makes payment links, shows a page to pay at, and answers what was paid. */
import { createServer } from "node:http";

type Link = { id: string; amount: number; status: string; callback_url: string; payments: object[] | null };

export function startRazorpay(port: number) {
  const links = new Map<string, Link>();
  createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const [, area, id, action] = request.url!.split("?")[0].split("/");

    // The page where people pay. Paying sends them back, unless they close the window first.
    if (area === "page") {
      const link = links.get(id)!;
      if (request.method === "POST" && link.status === "created") {
        link.status = "paid";
        link.payments = [{ payment_id: `pay_${id}`, method: "upi", status: "captured", created_at: Math.floor(Date.now() / 1000), amount: link.amount }];
        if (action === "leave") return response.end("Paid");
        response.writeHead(303, { Location: `${link.callback_url}?razorpay_payment_link_status=paid` });
        return response.end();
      }
      response.writeHead(200, { "Content-Type": "text/html" });
      return response.end(`<h1>Pay ${link.amount} paise</h1><p>${link.status}</p><form method="post"><button>Pay now</button>
        <button formaction="/page/${id}/leave">Pay and close</button></form>`);
    }

    const [, secret] = Buffer.from((request.headers.authorization ?? "").slice(6), "base64").toString().split(":");
    if (secret !== "right-secret") return json(401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
    if (area === "payments") return json(200, { items: [] });
    if (request.method === "POST" && !id) {
      const body = JSON.parse(text);
      const link: Link = { id: `plink_${links.size + 1}`, amount: body.amount, status: "created", callback_url: body.callback_url, payments: null };
      links.set(link.id, link);
      return json(200, { ...link, short_url: `http://127.0.0.1:${port}/page/${link.id}` });
    }
    const link = links.get(id);
    if (!link) return json(400, { error: { description: "The id provided does not exist" } });
    if (action === "cancel") {
      if (link.status !== "created") return json(400, { error: { description: "cannot cancel" } });
      link.status = "cancelled";
    }
    json(200, { ...link, amount_paid: link.status === "paid" ? link.amount : 0 });
  }).listen(port, "127.0.0.1");
}
