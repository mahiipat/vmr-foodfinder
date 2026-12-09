import { Suspense } from "react";
import SaveRestaurant from "./saveRestaurant";

export default function SaveRestaurantPage() {
  return <Suspense fallback={<p>Loading restaurant...</p>}><SaveRestaurant /></Suspense>;
}
