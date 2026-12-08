const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.body.appendChild(script);
  });
}

// Resolves with the signed payment fields to verify on the server, or null if the window was closed.
export async function payWithRazorpay(order, description) {
  await loadCheckout();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: order.razorpay_key_id,
      order_id: order.razorpay_order_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: 'Smart Clinic OS',
      description,
      handler: (response) => resolve(response),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
