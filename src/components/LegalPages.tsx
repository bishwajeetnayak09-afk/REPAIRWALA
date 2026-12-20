import React from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type { AppRoute } from '../types/domain';

interface LegalPageProps {
  page: 'privacy' | 'terms' | 'refund';
  onNavigate: (route: AppRoute) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({ page, onNavigate }) => {
  const title =
    page === 'privacy'
      ? 'Privacy Policy (India DPDP Act 2023)'
      : page === 'terms'
      ? 'Terms of Service'
      : 'Cancellation & Refund Policy';

  return (
    <div className="min-h-screen bg-[#050507] text-[#F5F5F7] px-5 sm:px-8 py-10">
      <div className="mx-auto max-w-3xl">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#a1a1b0] hover:text-white transition mb-8 min-h-[40px] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to RepairWala</span>
        </button>

        <div className="rw-glass rounded-3xl p-7 sm:p-11 space-y-7">
          <div className="flex items-start gap-3 border-b border-white/10 pb-6">
            <ShieldCheck className="h-6 w-6 text-violet-300 mt-1 shrink-0" aria-hidden="true" />
            <div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold text-white">{title}</h1>
              <p className="mt-2 text-xs sm:text-sm text-[#9b9ba8]">
                Last updated: December 2026 · Applicable to RepairWala SaaS users in India
              </p>
            </div>
          </div>

          {page === 'privacy' && (
            <div className="space-y-6 text-sm sm:text-base text-[#c8c8d4] leading-relaxed">
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">1. Hum Kya Data Lete Hain (Data Minimization)</h2>
                <p>
                  Sirf utna hi data liya jata hai jitna repair job manage karne ke liye zaroori hai:
                </p>
                <ul className="mt-2 list-disc pl-5 space-y-1 text-[#a9a9b8]">
                  <li>Shop Owner: Shop name, owner name, email, 10-digit mobile number, optional address.</li>
                  <li>Customer Job Card: Customer name, 10-digit WhatsApp number, item category, problem description, optional verified photo (JPG/PNG/WEBP), cost/advance, delivery date.</li>
                  <li>Koi contacts list, microphone, location, ya Aadhaar/PAN data nahi liya jata.</li>
                </ul>
              </section>

              <section>
                <h2 className="text-lg font-semibold text-white mb-2">2. Data Kyun Lete Hain &amp; Consent</h2>
                <p>
                  Digital job card banane, WhatsApp status updates bhejne, public tracking (Job ID + phone verified), aur baki paisa khata maintain karne ke liye. Signup aur har Naya Job Card form pe explicit DPDP consent checkbox mandatory hai:
                  <em className="text-white block mt-1">
                    &ldquo;Customer ne apna naam/number status update ke liye dene ki permission di hai.&rdquo;
                  </em>
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold text-white mb-2">3. Kitne Din Data Rakhte Hain (Retention)</h2>
                <p>
                  Active job cards aur khata records tab tak rakhe jate hain jab tak shop owner account active rakhta hai ya khud delete nahi karta. Account delete karne ya job card delete karne par related customer details aur photo turant erase kar diye jate hain (maximum 30 days backup purge cycle in Supabase cloud mode).
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold text-white mb-2">4. Security Safeguards &amp; Erasure Rights</h2>
                <p>
                  Shop owner kabhi bhi Job Detail page ya Settings se kisi bhi customer ka data permanently delete kar sakte hain aur apna poora data JSON format me export kar sakte hain. Public tracking page IDOR-protected hai — Job ID aur matching mobile number dono ke bina koi record nahi dikhta.
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold text-white mb-2">5. Grievance &amp; Data Erasure Requests</h2>
                <p className="text-[#a9a9b8]">
                  Privacy ya data deletion request ke liye, customer apni repair shop se directly contact kar sakte hain (shop owner Job Detail page par <strong className="text-white">Delete Customer Data</strong> se personal data turant erase kar sakte hain), ya <strong className="text-white">Dukaan Settings</strong> me JSON export tool use kar sakte hain.
                </p>
              </section>
            </div>
          )}

          {page === 'terms' && (
            <div className="space-y-6 text-sm sm:text-base text-[#c8c8d4] leading-relaxed">
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">1. Service Overview</h2>
                <p>
                  RepairWala ek cloud-ready workshop management SaaS hai jo local repair shops ko digital job cards, billing calculations, WhatsApp message links, aur khata ledger provide karta hai.
                </p>
              </section>
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">2. Shop Owner Responsibilities</h2>
                <p>
                  Shop owner zimmedar hai ki woh har customer ka data enter karne se pehle unki permission le (DPDP Act 2023), apna password safe rakhe, aur illegal/malicious files upload na kare.
                </p>
              </section>
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">3. Plans &amp; Fair Usage</h2>
                <p>
                  Free plan me 50 jobs per month included hain. Pro plan (₹49 first month, phir ₹99/month) unlimited job cards aur cloud sync unlock karta hai. Pro ek one-time Razorpay payment hai (30 days validity, no auto-debit, manual renewal).
                </p>
              </section>
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">4. Account Termination</h2>
                <p>
                  Misuse, scraping, unauthorized IDOR probing, ya repeated abuse ki sthiti me account suspend kiya ja sakta hai.
                </p>
              </section>
            </div>
          )}

          {page === 'refund' && (
            <div className="space-y-6 text-sm sm:text-base text-[#c8c8d4] leading-relaxed">
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">1. One-Time 30-Day Payment</h2>
                <p>
                  RepairWala Pro plan (₹49 first month, phir ₹99/month) ek one-time payment hai 30 days validity ke liye. Koi auto-debit nahi hota — 30 din baad aap manually renew kar sakte hain.
                </p>
              </section>
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">2. Duplicate Charge &amp; Refund Policy</h2>
                <p>
                  Agar technical error se duplicate payment debit ho jaye (server verification duplicate activation rokta hai), to verified transaction 5–7 business days me original payment method pe refund kar diya jayega.
                </p>
              </section>
              <section>
                <h2 className="text-lg font-semibold text-white mb-2">3. 7-Day First-Time Satisfaction Window</h2>
                <p>
                  First-time Pro subscribers purchase ke 7 din ke andar billing support pe request bhej kar full refund claim kar sakte hain agar service unke shop workflow me fit na ho.
                </p>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
