import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json(
    {
      status: "ok",
      service: "pulsecheck-uptime-monitor",
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function HEAD() {
  await connection();
  return new Response(null, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
