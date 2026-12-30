import { NextRequest } from 'next/server'
import { handleFlowEndpoint } from '@/lib/whatsapp/flows/endpoint'

export async function POST(request: NextRequest) {
  return handleFlowEndpoint(request, request.nextUrl.searchParams.get('flow_id'))
}
