using Microsoft.AspNetCore.Mvc;

namespace TphrcUptime.Controllers;

public sealed class HomeController : Controller
{
    [HttpGet]
    public IActionResult Index()
    {
        ViewData["Title"] = "TphrcUptime — System Uptime Monitor (.NET 10)";
        return View();
    }
}
