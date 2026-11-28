import { NextResponse } from 'next/server';
import { getSessionUser } from '@/server/session';
import { validateProfilePatch, updateOwnProfile } from '@/server/profile';

export const dynamic = 'force-dynamic';

export async function PATCH(request) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ message: 'Authentication required.' }, { status: 401 });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ message: 'Invalid JSON body.' }, { status: 400 });
    }
    const patch = validateProfilePatch(body);
    return NextResponse.json(await updateOwnProfile(user.id, patch));
  } catch (error) {
    return NextResponse.json(
      { message: error?.message || 'Request failed.' },
      { status: error?.status || 500 },
    );
  }
}
