"use client";
import { ALL_ALLERGENS, allergenLabels, type Allergen } from "../../lib/dietary";

type Props = {
    selected: Allergen[];
    onChange: (next: Allergen[]) => void;
    disabled?: boolean;
};

// Separate from dietary needs: allergies are a safety issue, so the app only shows official chain
// charts and warnings, and lets the person with the allergy remove a place from the vote.
export default function AllergyPicker({ selected, onChange, disabled }: Props) {
    function toggle(allergen: Allergen) {
        onChange(selected.includes(allergen) ? selected.filter((item) => item !== allergen) : [...selected, allergen]);
    }

    return (
        <div className="mt-10">
            <h3 className="font-serif text-2xl"> Food allergies. </h3>
            <p className="mt-2 text-sm text-[#68665A]">
                Optional. Your group sees which allergies to watch for, but not who has them.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {ALL_ALLERGENS.map((allergen) => (
                    <label key={allergen} className="flex items-center gap-3 border border-[#343329]/20 px-4 py-3">
                        <input
                            type="checkbox"
                            checked={selected.includes(allergen)}
                            disabled={disabled}
                            onChange={() => toggle(allergen)}
                        />
                        <span className="text-sm">{allergenLabels[allergen]}</span>
                    </label>
                ))}
            </div>

            <p className="mt-3 text-xs leading-5 text-[#777466]">
                Chains show their official allergen chart. Other restaurants get links to their own menu and
                allergy pages plus a call button. During voting you can remove any restaurant that isn&apos;t safe
                for you. Always confirm with staff: kitchens can have cross-contact.
            </p>
        </div>
    );
}
