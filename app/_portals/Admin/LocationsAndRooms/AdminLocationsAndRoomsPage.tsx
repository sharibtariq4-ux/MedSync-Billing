// Admin portal › Locations And Rooms · route /dashboard/admin/locations
// Page: Locations, bookable rooms and shared equipment.
"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { listResources, saveLocation, saveRoom, type Location, type Room } from "@/app/lib/practice-client";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

/** Locations, bookable rooms and shared equipment. Bookings can't double-book a room or device. */
export default function LocationsPage() {
  const [locations, setLocations] = useState<Location[] | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [newLocation, setNewLocation] = useState({ name: "", address: "", phone: "" });
  const [newRoom, setNewRoom] = useState({ name: "", kind: "ROOM" as Room["kind"], locationId: "" });

  useEffect(() => {
    let cancelled = false;
    listResources()
      .then((result) => {
        if (cancelled) return;
        setLocations(result.locations);
        setRooms(result.rooms);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Locations could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function act(work: () => Promise<unknown>) {
    setError("");
    try {
      await work();
      setReload((value) => value + 1);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "That didn't work.");
    }
  }

  const locationName = (id: string | null) => locations?.find((location) => location.id === id)?.name ?? "Any location";

  return (
    <AdminSectionPage title="Locations, rooms & equipment" description="Where visits happen and what they use. A room or piece of equipment can't be booked for two visits at once.">
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!locations ? (
        <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card title="Locations">
            <ul className="divide-y divide-line">
              {locations.map((location) => (
                <li key={location.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-ink">{location.name}</p>
                    <p className="text-xs text-ink-muted">{[location.address, location.phone].filter(Boolean).join(" · ") || "No address"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={location.active ? "success" : "neutral"}>{location.active ? "Open" : "Closed"}</StatusBadge>
                    <Button size="sm" variant="ghost" onClick={() => act(() => saveLocation(location.id, { active: !location.active }))}>{location.active ? "Close" : "Reopen"}</Button>
                  </div>
                </li>
              ))}
              {!locations.length && <li className="py-2 text-sm text-ink-muted">No locations yet.</li>}
            </ul>
            <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_140px_auto]">
              <input className={fieldControlClass} aria-label="Location name" placeholder="Name" value={newLocation.name} onChange={(event) => setNewLocation({ ...newLocation, name: event.target.value })} />
              <input className={fieldControlClass} aria-label="Address" placeholder="Address" value={newLocation.address} onChange={(event) => setNewLocation({ ...newLocation, address: event.target.value })} />
              <PhoneField label="Phone" value={newLocation.phone} onChange={(phone) => setNewLocation({ ...newLocation, phone })} error={phoneError(newLocation.phone) && newLocation.phone.length > 6 ? phoneError(newLocation.phone) : undefined} />
              <Button
                aria-label="Add location"
                disabled={!newLocation.name.trim()}
                onClick={() => act(async () => {
                  await saveLocation(null, { name: newLocation.name, address: newLocation.address || null, phone: newLocation.phone || null });
                  setNewLocation({ name: "", address: "", phone: "" });
                })}
              >
                <Plus className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </Card>

          <Card title="Rooms & equipment">
            <ul className="divide-y divide-line">
              {rooms.map((room) => (
                <li key={room.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-ink">{room.name}</p>
                    <p className="text-xs text-ink-muted">{room.kind === "ROOM" ? "Room" : "Equipment"} · {locationName(room.locationId)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={room.active ? "success" : "neutral"}>{room.active ? "Bookable" : "Out of service"}</StatusBadge>
                    <Button size="sm" variant="ghost" onClick={() => act(() => saveRoom(room.id, { active: !room.active }))}>{room.active ? "Take out of service" : "Put back"}</Button>
                  </div>
                </li>
              ))}
              {!rooms.length && <li className="py-2 text-sm text-ink-muted">No rooms or equipment yet.</li>}
            </ul>
            <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_130px_1fr_auto]">
              <input className={fieldControlClass} aria-label="Room or equipment name" placeholder="e.g. Exam 2, Ultrasound" value={newRoom.name} onChange={(event) => setNewRoom({ ...newRoom, name: event.target.value })} />
              <select className={fieldControlClass} aria-label="Kind" value={newRoom.kind} onChange={(event) => setNewRoom({ ...newRoom, kind: event.target.value as Room["kind"] })}>
                <option value="ROOM">Room</option>
                <option value="EQUIPMENT">Equipment</option>
              </select>
              <select className={fieldControlClass} aria-label="Location" value={newRoom.locationId} onChange={(event) => setNewRoom({ ...newRoom, locationId: event.target.value })}>
                <option value="">Any location</option>
                {locations.filter((location) => location.active).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
              </select>
              <Button
                aria-label="Add room or equipment"
                disabled={!newRoom.name.trim()}
                onClick={() => act(async () => {
                  await saveRoom(null, { name: newRoom.name, kind: newRoom.kind, locationId: newRoom.locationId || null });
                  setNewRoom({ ...newRoom, name: "" });
                })}
              >
                <Plus className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </Card>
        </div>
      )}
    </AdminSectionPage>
  );
}
